#!/usr/bin/env node
// Downloads the two speech-to-text models Cortex uses into ~/.cortex/models (about 140 MB), from huggingface.co.
// They run on this computer: what you say is never sent anywhere. Run again to fetch only what is missing.
// Each model is fetched at one fixed revision (the commit named below), so everybody gets the same files that were tried with Cortex.
//   node scripts/get-voice-models.mjs          both models
//   node scripts/get-voice-models.mjs --fast   only the quick one (Moonshine, about 64 MB)
//   node scripts/get-voice-models.mjs --best   also the careful one (Whisper small, about 250 MB more): slower by a second or two, and it
//                                              hears accents and noisy rooms much better. Cortex uses it whenever it is there
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Readable, Transform } from 'node:stream'
import os from 'node:os'
import path from 'node:path'

const DIR = path.join(os.homedir(), '.cortex', 'models') // the one place the bridge reads them from
const FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
// the revision of each model on huggingface.co (its commit). To move to a newer one: read the changes there, put the new commit here, delete the model's folder and run this again
const REV = { 'onnx-community/moonshine-base-ONNX': 'b1e9b6aae3c3c7298f10c3798393fdf38e8fbbad', 'Xenova/whisper-base': '64da57285918e20ea79ea5c88eed7197933abaa8', 'Xenova/whisper-small': '2d67713f236afa48a18992566e7647f6ca848e13' }
const MODELS = ['onnx-community/moonshine-base-ONNX', ...(process.argv.includes('--fast') ? [] : ['Xenova/whisper-base']), ...(process.argv.includes('--best') ? ['Xenova/whisper-small'] : [])]
const WAIT = 30000, QUIET = 60000 // how long the server may take to answer, and how long a download may stand still
const mb = (n) => (n / 1048576).toFixed(1) + ' MB'
let got = 0, had = 0
for (const m of MODELS) for (const f of FILES) {
  const to = path.join(DIR, m, f)
  if (await stat(to).then((s) => s.size > 0, () => false)) { had++; continue }
  // given up when the server does not answer, or when nothing has arrived for a minute: never a download that hangs for ever
  const stop = new AbortController(); let timer = setTimeout(() => stop.abort(), WAIT)
  const r = await fetch(`https://huggingface.co/${m}/resolve/${REV[m]}/${f}`, { redirect: 'follow', signal: stop.signal }).catch((e) => ({ ok: false, status: stop.signal.aborted ? 'nothing in time' : e.cause?.code || e.message }))
  if (!r.ok || !r.body) { clearTimeout(timer); console.error(`Could not get ${m}/${f}: the server answered ${r.status}. Nothing else was changed; run this again later.`); process.exit(1) }
  await mkdir(path.dirname(to), { recursive: true })
  const tmp = to + '.part', alive = new Transform({ transform(c, _e, cb) { clearTimeout(timer); timer = setTimeout(() => stop.abort(), QUIET); cb(null, c) } })
  try { await pipeline(Readable.fromWeb(r.body), alive, createWriteStream(tmp)); clearTimeout(timer); await rename(tmp, to) } catch (e) { clearTimeout(timer); await rm(tmp, { force: true }); console.error(`The download of ${m}/${f} stopped: ${stop.signal.aborted ? 'nothing arrived for a minute' : e.message}. Run this again.`); process.exit(1) }
  got++; console.log(`${m}/${f}  ${mb((await stat(to)).size)}`)
}
console.log(got ? `Done: ${got} files saved in ${DIR}${had ? `, ${had} were already there` : ''}. Voice works the next time you open Cortex.` : `Nothing to do: all ${had} files are already in ${DIR}.`)
