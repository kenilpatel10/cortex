import { env, pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers'
/** Speech to text on this computer. The model and the runtime come from the bridge (~/.cortex/models); nothing is fetched from, or sent to, the internet. */
env.allowRemoteModels = false; env.allowLocalModels = true; env.localModelPath = '/api/model/'; env.useBrowserCache = false
const wasm = env.backends.onnx.wasm!; wasm.wasmPaths = '/api/ort/v2/'; wasm.numThreads = typeof SharedArrayBuffer === 'undefined' ? 1 : Math.min(6, Math.max(1, (navigator.hardwareConcurrency || 4) - 2))
// Moonshine takes as long as your sentence, so a short command is quick; Whisper always works through 30 seconds of sound. Whisper stays as the fallback when the other model is not there
// Whisper small hears accents and a noisy room much better, for a second or two more: it is used whenever it has been downloaded (get-voice-models.mjs --best)
const FAST = 'onnx-community/moonshine-base-ONNX', BEST = 'Xenova/whisper-small', has = (m: string) => fetch(`/api/model/${m}/config.json`).then((r) => r.ok, () => false)
let asr: Promise<AutomaticSpeechRecognitionPipeline> | null = null, fast = false
const load = () => (asr ??= (async () => {
  const best = await has(BEST); fast = !best && await has(FAST)
  return (await pipeline('automatic-speech-recognition', best ? BEST : fast ? FAST : 'Xenova/whisper-base', { dtype: 'q8', device: 'wasm' })) as AutomaticSpeechRecognitionPipeline
})())
onmessage = async (e: MessageEvent<{ id: number; audio?: Float32Array }>) => {
  const { id, audio } = e.data
  try {
    const p = await load(); if (!audio) return postMessage({ id, text: '' })
    const t = performance.now(), run = async (a: Float32Array, o: object) => { const r = await p(a, o); return (Array.isArray(r) ? r.map((x) => x.text).join(' ') : r.text).trim() }
    const most = Math.max(8, Math.ceil((audio.length / 16000) * 7)); let text = await run(audio, fast ? { max_new_tokens: most } : { language: 'english', task: 'transcribe', max_new_tokens: 120 })
    if (!text && fast) { // one very short word ("no", "allow") can come back empty: make it louder and insist on a word
      let top = 0.01; for (const v of audio) top = Math.max(top, Math.abs(v)); text = await run(audio.map((v) => (v * 0.9) / top), { max_new_tokens: most, min_new_tokens: 2 }); if (top < 0.03 || text.split(/\s+/).length > 3) text = '' // silence, or made up
    }
    postMessage({ id, text, ms: Math.round(performance.now() - t) })
  } catch (err) { asr = null; postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
