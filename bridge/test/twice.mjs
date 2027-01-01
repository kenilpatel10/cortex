// Command+C twice, as the Mac helper counts it (hands.swift, Twice): made-up numbers only, the real clipboard and keyboard are not touched.  node test/twice.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url'
if (process.platform !== 'darwin') { console.log('twice: only on a Mac'); process.exit(0) }
const T = mkdtempSync(path.join(os.tmpdir(), 'twice-')), bin = path.join(T, 'h'); let bad = 0
try {
  execFileSync('swiftc', ['-O', '-parse-as-library', '-swift-version', '5', path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'hands', 'hands.swift'), '-o', bin], { stdio: ['ignore', 'ignore', 'inherit'] })
  const cases = [['twice, quickly', '0 5 1|1 6 2|1.25 7 3', '001'], ['twice, slowly', '0 5 1|1 6 2|1.9 7 3', '000'], ['once', '0 5 1|1 6 2|1.3 6 9', '000'], ['one copy written in two goes', '0 5 1|1 6 2|1.04 7 2', '000'],
    ['a clipboard program writes it again', '0 5 1|1 6 2|1.3 7 2', '000'], ['three times is once', '0 5 1|1 6 2|1.2 7 3|1.4 8 4', '0010'], ['what was there at the start does not count', '0 5 1|0.2 6 2', '00'], ['two goes each, twice', '0 5 1|1 6 2|1.04 7 2|1.3 8 3|1.34 9 3', '00010']]
  for (const [name, inp, want] of cases) { const got = execFileSync(bin, ['--copies-try'], { input: inp.replaceAll('|', '\n') + '\n' }).toString().replace(/\s/g, ''); if (got !== want) { bad++; console.log(`FAIL  ${name}: ${got}, want ${want}`) } }
  console.log(`twice: ${cases.length - bad} of ${cases.length} passed`)
} finally { rmSync(T, { recursive: true, force: true }) }
process.exit(bad ? 1 : 0)
