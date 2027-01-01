// The eyes and hands of screen control. On macOS it is Cortex's own helper (desk-mac.mjs), built here from hands/hands.swift; everywhere else, and on a Mac
// where the helper cannot be built, it is DeskDive (desk-dive.mjs). Both have the same functions. CORTEX_DESK=deskdive asks for DeskDive on a Mac.
const want = process.platform === 'darwin' && process.env.CORTEX_DESK !== 'deskdive' && !process.env.DESKDIVE_FAKE && !process.env.DESKDIVE_BIN && !process.env.CORTEX_TEST
let M = null
if (want) {
  const mac = await import('./desk-mac.mjs')
  // not built yet, or the source is newer: it is built now, which takes a few seconds once. Without Apple's command line tools it cannot be, and DeskDive is used
  if (mac.handsReady() || await mac.handsBuild()) M = mac
}
M ||= await import('./desk-dive.mjs')
/** 'mac': Cortex's own helper. 'deskdive': DeskDive. */
export const deskKind = M.handsReady ? 'mac' : 'deskdive'
export const { deskAct, deskAnew, deskAt, deskFocus, deskHealth, deskWait, deskCause, deskClose, deskCrop, deskGone, deskHalt, deskIdle, deskLaunch, deskLook, deskMarks, deskOnHands, deskOpen, deskOwnBar, deskPeek, deskReady, deskResume, deskSaid, deskState, deskView, deskWhy } = M
/** Only Cortex's own helper can read what is selected in another app. */
export const deskPicked = M.deskPicked ?? (async () => ({ ok: false, text: '', app: '', why: 'none' }))
