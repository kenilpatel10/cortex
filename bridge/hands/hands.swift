// Cortex's own eyes and hands on macOS: pictures of the screen (macOS's screenshot program) and the mouse and keyboard (Quartz events).
// It is spoken to with one JSON object per line and answers with one per line. It decides nothing, keeps nothing and sends nothing anywhere:
// what to look at and what to press is decided in drive.mjs, with its checks. It works with the permissions macOS gave to Cortex.
// Build: swiftc -O -parse-as-library -swift-version 5 hands.swift -o cortex-hands   (desk-mac.mjs does this by itself when the file is newer)
import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func say(_ o: [String: Any]) {
  guard let d = try? JSONSerialization.data(withJSONObject: o), var s = String(data: d, encoding: .utf8) else { return }
  s += "\n"; FileHandle.standardOutput.write(s.data(using: .utf8)!)
}
func rect(_ r: CGRect) -> [String: Any] { ["x": Double(r.origin.x), "y": Double(r.origin.y), "width": Double(r.width), "height": Double(r.height)] }
func num(_ v: Any?) -> Double? { (v as? NSNumber)?.doubleValue }

// ---- seeing ----
// Pictures come from macOS's own screenshot program (/usr/sbin/screencapture). ScreenCaptureKit is quicker when it works, but on some Macs it stops
// answering for minutes at a time, for every program at once; the screenshot program kept working through that.
struct Screen { let id: CGDirectDisplayID; let frame: CGRect }
func displays() -> [Screen] {
  var n: UInt32 = 0; CGGetActiveDisplayList(0, nil, &n); var ids = [CGDirectDisplayID](repeating: 0, count: Int(n)); CGGetActiveDisplayList(n, &ids, &n)
  return ids.prefix(Int(n)).map { Screen(id: $0, frame: CGDisplayBounds($0)) }
}
func parent(_ pid: pid_t) -> pid_t { var info = kinfo_proc(), size = MemoryLayout<kinfo_proc>.stride, mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, pid]; return sysctl(&mib, 4, &info, &size, nil, 0) == 0 ? info.kp_eproc.e_ppid : -1 }
/** The app you are working in, as macOS itself says (the one with the keyboard). Needs Accessibility, which Cortex has when it may use the mouse. */
func frontApp() -> pid_t? {
  var v: CFTypeRef?; guard AXUIElementCopyAttributeValue(AXUIElementCreateSystemWide(), kAXFocusedApplicationAttribute as CFString, &v) == .success, let e = v else { return nil }
  var pid: pid_t = 0; return AXUIElementGetPid(e as! AXUIElement, &pid) == .success && pid > 0 ? pid : nil
}
/** The window in front: the first ordinary window of the app you are working in; when macOS does not say which app that is, the first ordinary window in its
 *  front-to-back order. Cortex's own sign is a window too (clear, over the whole screen, started by the same bridge as this helper): it never counts,
 *  or every picture would be of the screen the sign is on instead of the one you are working on. */
func frontWindow() -> (title: String, id: Int, app: String, bounds: CGRect)? {
  guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
  let bridge = getppid(), front = frontApp(); var ours = [pid_t: Bool](), first: (String, Int, String, CGRect)? = nil
  func mine(_ p: pid_t) -> Bool { if let k = ours[p] { return k }; let k = p == getpid() || parent(p) == bridge; ours[p] = k; return k }
  for w in list {
    guard (w[kCGWindowLayer as String] as? NSNumber)?.intValue == 0, let b = w[kCGWindowBounds as String] as? NSDictionary, let r = CGRect(dictionaryRepresentation: b as CFDictionary), r.width >= 80, r.height >= 60 else { continue }
    if let a = (w[kCGWindowAlpha as String] as? NSNumber)?.doubleValue, a < 0.05 { continue }
    let pid = (w[kCGWindowOwnerPID as String] as? NSNumber)?.int32Value ?? 0; if mine(pid) { continue }
    let it = ((w[kCGWindowName as String] as? String) ?? "", (w[kCGWindowNumber as String] as? NSNumber)?.intValue ?? 0, (w[kCGWindowOwnerName as String] as? String) ?? "", r)
    if let f = front, !mine(f) { if pid == f { return it } } else { return it }
    if first == nil { first = it }
  }
  return first
}
func pointer() -> CGPoint { CGEvent(source: nil)?.location ?? .zero }
func idle() -> Double { CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: CGEventType(rawValue: ~0)!) }
let tmp = NSTemporaryDirectory() + "cortex-hands-\(getpid()).jpg"
/** One picture of a part of the desktop, given in the desktop's own points. Given up after four seconds, and then really ended. */
func shot(_ r: CGRect) -> (CGImage?, String) {
  let p = Process(); p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
  p.arguments = ["-x", "-C", "-t", "jpg", "-R\(Int(r.minX)),\(Int(r.minY)),\(Int(r.width)),\(Int(r.height))", tmp]; p.standardOutput = FileHandle.nullDevice; let err = Pipe(); p.standardError = err
  do { try p.run() } catch { return (nil, "the screenshot program could not be started") }
  let until = Date().addingTimeInterval(4); while p.isRunning && Date() < until { usleep(4000) }
  if p.isRunning { p.terminate(); return (nil, "macOS did not give a picture of the screen in four seconds") }
  // the file is read whole before it is removed: the picture is only unpacked later, when it is drawn
  defer { try? FileManager.default.removeItem(atPath: tmp) }
  guard p.terminationStatus == 0, let bytes = try? Data(contentsOf: URL(fileURLWithPath: tmp)), let src = CGImageSourceCreateWithData(bytes as CFData, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
    let e = String(data: err.fileHandleForReading.availableData, encoding: .utf8) ?? ""; return (nil, e.contains("could not create image") ? "macOS does not let Cortex see the screen (Screen & System Audio Recording is off)" : "macOS gave no picture of the screen")
  }
  return (img, "")
}
func sized(_ img: CGImage, _ w: Int, _ h: Int) -> CGImage {
  if w >= img.width || h >= img.height { return img }
  guard let c = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return img }
  c.interpolationQuality = .high; c.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h)); return c.makeImage() ?? img
}
/** A pink ring on the picture, around the spot that is about to be clicked. */
func ringed(_ img: CGImage, _ x: Double, _ y: Double) -> CGImage {
  guard let c = CGContext(data: nil, width: img.width, height: img.height, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return img }
  c.draw(img, in: CGRect(x: 0, y: 0, width: img.width, height: img.height)); let r = max(16.0, Double(img.width) / 38)
  c.setStrokeColor(CGColor(red: 1, green: 0.31, blue: 0.64, alpha: 1)); c.setLineWidth(max(3, r / 5)); c.strokeEllipse(in: CGRect(x: x - r, y: Double(img.height) - y - r, width: r * 2, height: r * 2))
  return c.makeImage() ?? img
}
func look(_ j: [String: Any]) -> [String: Any] {
  let ds = displays(); guard !ds.isEmpty else { return ["ok": false, "why": "macOS reports no screen"] }
  let win = frontWindow(), pt = pointer(), want = (j["screen"] as? NSNumber)?.uint32Value ?? 0
  func holding(_ p: CGPoint) -> Screen? { ds.first { $0.frame.contains(p) } }
  // the screen that was asked for; else the one with the window in front; else the one with the pointer; else the main one
  let disp = ds.first { $0.id == want } ?? (win.flatMap { holding(CGPoint(x: $0.bounds.midX, y: $0.bounds.midY)) }) ?? holding(pt) ?? ds.first { $0.id == CGMainDisplayID() } ?? ds[0], f = disp.frame
  var cover = f
  if let c = j["crop"] as? [String: Any], let cx = num(c["x"]), let cy = num(c["y"]), let cw = num(c["width"]), let ch = num(c["height"]) {
    let w = min(cw, Double(f.width)), h = min(ch, Double(f.height)), x = max(0, min(Double(f.width) - w, cx - w / 2)), y = max(0, min(Double(f.height) - h, cy - h / 2))
    cover = CGRect(x: (Double(f.minX) + x).rounded(), y: (Double(f.minY) + y).rounded(), width: w.rounded(), height: h.rounded())
  }
  let (got, why) = shot(cover); guard var img = got else { return ["ok": false, "why": why] }
  // as many dots as the screen really has, made smaller only to fit the size that was asked for
  if let m = j["max"] as? [Any], m.count == 2, let mw = num(m[0]), let mh = num(m[1]) { let k = min(1, min(mw / Double(img.width), mh / Double(img.height))); if k < 1 { img = sized(img, Int((Double(img.width) * k).rounded()), Int((Double(img.height) * k).rounded())) } }
  if let r = j["ring"] as? [String: Any], let rx = num(r["x"]), let ry = num(r["y"]) { img = ringed(img, (rx - Double(cover.minX)) / Double(cover.width) * Double(img.width), (ry - Double(cover.minY)) / Double(cover.height) * Double(img.height)) }
  let rep = NSBitmapImageRep(cgImage: img), png = (j["fmt"] as? String) == "png"
  guard let data = png ? rep.representation(using: .png, properties: [:]) : rep.representation(using: .jpeg, properties: [.compressionFactor: 0.82]) else { return ["ok": false, "why": "the picture could not be packed"] }
  var o: [String: Any] = ["ok": true, "img": data.base64EncodedString(), "jpeg": !png, "w": img.width, "h": img.height, "b": rect(cover), "screen": Int(disp.id), "screens": ds.map { ["id": Int($0.id), "bounds": rect($0.frame)] as [String: Any] }, "pointer": ["x": Double(pt.x), "y": Double(pt.y)], "idle": idle()]
  if let v = win { o["window"] = ["title": String(v.title.prefix(160)), "id": v.id, "app": v.app, "bounds": rect(v.bounds)] as [String: Any] }
  return o
}

// ---- doing ----
let source = CGEventSource(stateID: .hidSystemState)
func post(_ e: CGEvent?) { e?.post(tap: .cghidEventTap) }
func nap(_ ms: UInt32) { usleep(ms * 1000) }
func mouse(_ t: CGEventType, _ p: CGPoint, _ b: CGMouseButton = .left, _ n: Int64 = 1) { let e = CGEvent(mouseEventSource: source, mouseType: t, mouseCursorPosition: p, mouseButton: b); e?.setIntegerValueField(.mouseEventClickState, value: n); e?.flags = []; post(e) }
/** The pointer goes there in a few steps, as a hand would: some pages only wake a button up when the pointer really arrives over it. */
func glide(to p: CGPoint, drag: Bool = false) {
  let a = pointer(), dist = hypot(p.x - a.x, p.y - a.y), steps = max(1, min(12, Int(dist / 90)))
  for i in 1...steps { let k = CGFloat(i) / CGFloat(steps); mouse(drag ? .leftMouseDragged : .mouseMoved, CGPoint(x: a.x + (p.x - a.x) * k, y: a.y + (p.y - a.y) * k)); nap(drag ? 14 : 6) }
}
let KEYS: [String: CGKeyCode] = [
  "a": 0, "s": 1, "d": 2, "f": 3, "h": 4, "g": 5, "z": 6, "x": 7, "c": 8, "v": 9, "b": 11, "q": 12, "w": 13, "e": 14, "r": 15, "y": 16, "t": 17, "1": 18, "2": 19, "3": 20, "4": 21, "6": 22, "5": 23, "=": 24, "9": 25, "7": 26, "-": 27, "8": 28, "0": 29, "]": 30, "o": 31, "u": 32, "[": 33, "i": 34, "p": 35, "l": 37, "j": 38, "'": 39, "k": 40, ";": 41, "\\": 42, ",": 43, "/": 44, "n": 45, "m": 46, ".": 47, "`": 50,
  "enter": 36, "return": 36, "tab": 48, "space": 49, "backspace": 51, "delete": 51, "escape": 53, "esc": 53, "forwarddelete": 117, "del": 117, "home": 115, "end": 119, "pageup": 116, "pagedown": 121, "left": 123, "right": 124, "down": 125, "up": 126,
  "f1": 122, "f2": 120, "f3": 99, "f4": 118, "f5": 96, "f6": 97, "f7": 98, "f8": 100, "f9": 101, "f10": 109, "f11": 103, "f12": 111]
let MODS: [String: CGEventFlags] = ["cmd": .maskCommand, "command": .maskCommand, "super": .maskCommand, "meta": .maskCommand, "ctrl": .maskControl, "control": .maskControl, "alt": .maskAlternate, "option": .maskAlternate, "opt": .maskAlternate, "shift": .maskShift, "fn": .maskSecondaryFn]
func key(_ code: CGKeyCode, _ flags: CGEventFlags = []) { for down in [true, false] { let e = CGEvent(keyboardEventSource: source, virtualKey: code, keyDown: down); e?.flags = flags; post(e); nap(12) } }
/** Text as it is written, whatever keyboard layout is set: each piece is handed over as characters, not as keys. */
func type(_ s: String) {
  var buf: [UniChar] = []
  func flush() { if buf.isEmpty { return }; for down in [true, false] { let e = CGEvent(keyboardEventSource: source, virtualKey: 0, keyDown: down); e?.flags = []; e?.keyboardSetUnicodeString(stringLength: buf.count, unicodeString: buf); post(e); nap(4) }; buf = []; nap(6) }
  for ch in s { if ch == "\n" || ch == "\r\n" { flush(); key(36) } else if ch == "\t" { flush(); key(48) } else { let u = Array(String(ch).utf16); if buf.count + u.count > 16 { flush() }; buf += u } }
  flush()
}
func act(_ j: [String: Any]) -> [String: Any] {
  guard AXIsProcessTrusted() || CGPreflightPostEventAccess() else { return ["ok": false, "why": "macOS does not let Cortex use the mouse and keyboard yet (Accessibility is off)", "perm": true] }
  let kind = j["kind"] as? String ?? "", p = CGPoint(x: num(j["x"]) ?? 0, y: num(j["y"]) ?? 0)
  switch kind {
  case "move": glide(to: p)
  case "click":
    let right = (j["button"] as? String) == "right", b: CGMouseButton = right ? .right : .left, n = max(1, min(3, Int(num(j["count"]) ?? 1)))
    glide(to: p); nap(40)
    for i in 1...n { mouse(right ? .rightMouseDown : .leftMouseDown, p, b, Int64(i)); nap(28); mouse(right ? .rightMouseUp : .leftMouseUp, p, b, Int64(i)); nap(70) }
  case "drag":
    let q = CGPoint(x: num(j["x2"]) ?? 0, y: num(j["y2"]) ?? 0)
    glide(to: p); nap(60); mouse(.leftMouseDown, p); nap(120); glide(to: q, drag: true); nap(120); mouse(.leftMouseUp, q)
  case "scroll":
    glide(to: p); nap(30); let dy = Int(num(j["dy"]) ?? 0), n = min(40, abs(dy))
    if n > 0 { for _ in 1...n { post(CGEvent(scrollWheelEvent2Source: source, units: .line, wheelCount: 1, wheel1: dy > 0 ? -3 : 3, wheel2: 0, wheel3: 0)); nap(14) } }
  case "key":
    var flags: CGEventFlags = [], codes: [CGKeyCode] = []
    for k in (j["chord"] as? [String] ?? []) { let n = k.lowercased(); if let m = MODS[n] { flags.insert(m) } else if let c = KEYS[n] { codes.append(c) } else { return ["ok": false, "why": "there is no key called \(k)"] } }
    if codes.isEmpty { return ["ok": false, "why": "no key to press"] }
    for c in codes { key(c, flags) }
  case "text": type(j["text"] as? String ?? "")
  default: return ["ok": false, "why": "unknown action \(kind)"]
  }
  return ["ok": true]
}

@main struct Hands {
  static func main() {
    setvbuf(stdout, nil, _IONBF, 0)
    while let line = readLine(strippingNewline: true) {
      guard let d = line.data(using: .utf8), let j = (try? JSONSerialization.jsonObject(with: d)) as? [String: Any] else { continue }
      var o: [String: Any]
      switch j["do"] as? String ?? "" {
      case "look": o = look(j)
      case "act": o = act(j)
      case "idle": o = ["ok": true, "idle": idle()]
      case "perm": o = ["ok": true, "screen": CGPreflightScreenCaptureAccess(), "hands": AXIsProcessTrusted() || CGPreflightPostEventAccess()]
      default: o = ["ok": false, "why": "unknown request"]
      }
      o["id"] = j["id"] ?? 0; say(o)
    }
  }
}
