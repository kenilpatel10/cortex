import { EditorView, basicSetup } from 'codemirror'
import { EditorState, type Extension } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { indentWithTab } from '@codemirror/commands'
import { oneDark } from '@codemirror/theme-one-dark'

/** The code editor, loaded only when a file is first opened. */
const LANG: [RegExp, () => Promise<Extension>][] = [
  [/\.(m|c)?(t|j)sx?$/i, async () => (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true })], [/\.vue$/i, async () => (await import('@codemirror/lang-vue')).vue()], [/\.(json|jsonc|webmanifest)$/i, async () => (await import('@codemirror/lang-json')).json()],
  [/\.(css|scss|less)$/i, async () => (await import('@codemirror/lang-css')).css()], [/\.(html?|xml|svg)$/i, async () => (await import('@codemirror/lang-html')).html()], [/\.(md|mdx|markdown)$/i, async () => (await import('@codemirror/lang-markdown')).markdown()],
  [/\.py$/i, async () => (await import('@codemirror/lang-python')).python()], [/\.(java|kt|kts|gradle)$/i, async () => (await import('@codemirror/lang-java')).java()],
]
export async function edit(host: HTMLElement, name: string, text: string, o: { dirty(): void; save(): void; line?: number }): Promise<{ text(): string; stop(): void }> {
  const lang = await LANG.find(([rx]) => rx.test(name))?.[1]().catch(() => []) ?? []
  const v = new EditorView({ parent: host, state: EditorState.create({ doc: text, extensions: [keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => (o.save(), true) }, indentWithTab]), basicSetup, oneDark, lang, EditorView.updateListener.of((u) => { if (u.docChanged) o.dirty() }), EditorView.theme({ '&': { height: '100%', fontSize: '12.5px', backgroundColor: '#0a0d14' }, '.cm-scroller': { fontFamily: '"JetBrains Mono","SF Mono",ui-monospace,Menlo,monospace' }, '.cm-gutters': { backgroundColor: '#0a0d14', border: '0' } })] }) })
  if (o.line) { const l = v.state.doc.line(Math.min(v.state.doc.lines, Math.max(1, o.line))); v.dispatch({ selection: { anchor: l.from }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }) }
  return { text: () => v.state.doc.toString(), stop: () => v.destroy() }
}
