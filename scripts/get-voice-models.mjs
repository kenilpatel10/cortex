#!/usr/bin/env node
// Downloads the two speech-to-text models Cortex uses into ~/.cortex/models (about 140 MB), from huggingface.co.
// They run on this computer: what you say is never sent anywhere. Run again to fetch only what is missing.
//   node scripts/get-voice-models.mjs          both models
//   node scripts/get-voice-models.mjs --fast   only the quick one (Moonshine, about 64 MB)
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import os from 'node:os'
import path from 'node:path'

const DIR = path.join(os.homedir(), '.cortex', 'models') // the one place the bridge reads them from
const FILES = ['config.json', 'generation_config.json', 'preprocessor_config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx']
const MODELS = ['onnx-community/moonshine-base-ONNX', ...(process.argv.includes('--fast') ? [] : ['Xenova/whisper-base'])]
const mb = (n) => (n / 1048576).toFixed(1) + ' MB'
let got = 0, had = 0
for (const m of MODELS) for (const f of FILES) {
  const to = path.join(DIR, m, f)
  if (await stat(to).then((s) => s.size > 0, () => false)) { had++; continue }
  const r = await fetch(`https://huggingface.co/${m}/resolve/main/${f}`, { redirect: 'follow' })
  if (!r.ok || !r.body) { console.error(`Could not get ${m}/${f}: the server answered ${r.status}. Nothing else was changed; run this again later.`); process.exit(1) }
  await mkdir(path.dirname(to), { recursive: true })
  const tmp = to + '.part'
  try { await pipeline(Readable.fromWeb(r.body), createWriteStream(tmp)); await rename(tmp, to) } catch (e) { await rm(tmp, { force: true }); console.error(`The download of ${m}/${f} stopped: ${e.message}. Run this again.`); process.exit(1) }
  got++; console.log(`${m}/${f}  ${mb((await stat(to)).size)}`)
}
console.log(got ? `Done: ${got} files saved in ${DIR}${had ? `, ${had} were already there` : ''}. Voice works the next time you open Cortex.` : `Nothing to do: all ${had} files are already in ${DIR}.`)
