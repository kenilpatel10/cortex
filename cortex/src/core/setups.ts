import type { Settings } from './store'

/** Ready-made setups: one press sets how much is on screen and how much moves. Theme, icons and order stay yours. */
type Key = 'home' | 'anim' | 'top' | 'bars' | 'off'
export interface Setup { id: string; name: string; sub: string; set: Required<Pick<Settings, 'home' | 'anim' | 'top' | 'bars'>> & { off: string[] } }
export const SETUPS: Setup[] = [
  { id: 'usual', name: 'Usual', sub: 'The notch is there on the home screen. Bars make room while you work.', set: { home: '3d', anim: 'full', top: 'hide', bars: 'hover', off: [] } },
  { id: 'focus', name: 'Focus', sub: 'Nothing but your work. Bars come out when you point at an edge.', set: { home: '3d', anim: 'full', top: 'hover', bars: 'hover', off: ['feed', 'sync', 'live'] } },
  { id: 'sight', name: 'All in sight', sub: 'The notch and the side bar always stay on screen.', set: { home: '3d', anim: 'full', top: 'show', bars: 'show', off: [] } },
  { id: 'light', name: 'Light', sub: 'A flat home screen and little motion. Easiest on the battery.', set: { home: 'lean', anim: 'reduced', top: 'hide', bars: 'hover', off: [] } },
]
/** What the person set that a setup does not touch (the Terminals list) is kept. */
export const setupPatch = (x: Setup, s: Settings): Pick<Settings, Key> => ({ ...x.set, off: [...x.set.off, ...(s.off ?? []).filter((k) => k === 'rail' || k === 'handles' || k === 'pick')] })
const plain = (s: Partial<Settings>) => [s.home ?? '3d', s.anim ?? 'full', s.top ?? 'hide', s.bars ?? 'hover', (s.off ?? []).filter((k) => k !== 'rail' && k !== 'handles' && k !== 'pick').sort().join()].join('|')
/** The setup that is on now, or '' when it was changed by hand. */
export const setupOf = (s: Settings): string => SETUPS.find((x) => plain(x.set) === plain(s))?.id ?? ''

/** What one control does, in a sentence: `key:value`, or the key alone. Shown under the small picture of Cortex while you point at the control. */
const SAY: Record<string, string> = {
  theme: 'The background and surfaces take these colours, everywhere in Cortex.', tint: 'Buttons, links and what is selected take this colour.',
  'home:3d': 'The home screen shows the particle brain.', 'home:lean': 'The home screen is flat: your numbers and lists, no 3D.',
  'anim:full': 'Everything moves.', 'anim:reduced': 'Only small movements stay.', 'anim:off': 'Nothing moves by itself.',
  'top:hover': 'The notch is hidden on every screen. Point at the middle of the top edge and it comes out.', 'top:hide': 'The notch stays on the home screen and hides in Terminals and Reviews.', 'top:show': 'The notch is always there. Terminals and Reviews get a little less room.',
  'bars:hover': 'The side bar is hidden on every screen. Point at that edge and it comes out.', 'bars:hide': 'The side bar stays on the home screen and hides in Terminals and Reviews.', 'bars:show': 'The side bar is always there, also while you work.', 'bars:off': 'There is no side bar at all. You move around with the round menu, search or the number keys.',
  'side:left': 'The side bar stands at the left edge.', 'side:right': 'The side bar stands at the right edge.',
  hover: 'Rest the pointer on an icon and its panel opens. Without this you click it.', 'hoverMs:quick': 'A panel opens almost at once.', 'hoverMs:normal': 'A panel opens after a short rest.', 'hoverMs:slow': 'A panel opens only when you really stay on an icon.',
  'by:right': 'Right-click anywhere and the round menu opens at the pointer.', 'by:space': 'Press Space while you are not typing and the round menu opens at the pointer.', extra: 'One more place in the round menu.',
  'at:notch': 'It gets an icon of its own in the notch.', 'at:more': 'It becomes a tab behind the last icon.', 'at:off': 'It leaves the notch. Search (⌘K) still opens it.',
  'spot:side': 'Whether this screen has an icon in the side bar.', 'spot:round': 'Whether this screen is in the round menu.',
  't:perm:bypass': 'A new Claude or Codex runs everything without asking you, also commands that delete or push.', 't:perm:auto': 'A new Claude or Codex goes ahead by itself and asks only when it looks risky.', 't:perm:own': 'A new Claude or Codex does what you set in its own settings.',
  't:view': 'Whether this view has a tab at the top of Terminals. Its key still opens it.', 't:list': 'Whether the panel with your sessions and files stands at the left in this view.', 't:first:last': 'Terminals opens with the view you used last.', 't:first': 'Terminals always opens with this view.',
  't:work:board': 'Every session is a tile on an open board you move and zoom.', 't:work:panes': 'The terminals you choose fill the window, side by side.', 't:scroll:move': 'Scrolling moves the board and the Map. Pinch to zoom.', 't:scroll:zoom': 'Scrolling zooms the board and the Map. Drag to move.', 't:size': 'The size of new tiles, and of all of them after Tidy up.', 't:live': 'More tiles stay connected at once; fewer is lighter on the computer.', 't:mini': 'The small map in the corner of the board.', 't:dots': 'The dots behind the tiles.', 't:font': 'The size of the letters in every terminal.',
  't:fold': 'How many quiet sessions a project shows before the rest is folded.', 't:brain': 'The particle brain in the middle of the Map.', 't:look:bots': 'Each session is a robot that says what it is about.', 't:look:screens': 'Each session shows the last lines of its screen.', 't:big': 'How large they are drawn in the Overview.', 't:rest': 'Also show the sessions that have nothing to do.',
  'off:live': 'The song, the timer or a nearly used plan limit stands beside the icons.', 'off:handles': 'A short line at the edge shows where a hidden bar comes out.', 'off:rail': 'In Terminals, point at the left edge and a hidden session list slides out.', 'off:pick': 'Select text in a terminal and a small bar offers to send it, add it to the chat, explain it or open it in a new terminal.', 'off:feed': 'Who reviewed or merged what, at the bottom of the home screen.', 'off:sync': 'How fresh your Azure data is, in the corner. It always comes back when something is wrong.',
}
export const sayOf = (key: string, val = ''): string => SAY[`${key}:${val}`] ?? SAY[key.startsWith('at:') ? 'at:' + val : key] ?? SAY[key.split(':').slice(0, 2).join(':')] ?? SAY[key.split(':')[0]!] ?? ''
/** Which movement shows it best: top, side, round, panel or rail. */
export const demoOf = (key: string): string => (key === 'top' ? 'top' : key === 'bars' || key === 'side' ? 'side' : key.startsWith('by:') || key === 'extra' || key.startsWith('spot:round') ? 'round' : key === 'hover' || key === 'hoverMs' ? 'panel' : key === 'off:rail' ? 'rail' : '')
