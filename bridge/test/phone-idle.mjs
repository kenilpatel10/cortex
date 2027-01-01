// A phone that was not used for 30 days is let go, and what you chose before stays as it was:  node test/phone-idle.mjs
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'; import path from 'node:path'
const T = mkdtempSync(path.join(os.tmpdir(), 'phone-')), F = path.join(T, 'p.json'), D = 86400000, ph = (c, name, at, seen) => ({ hash: c.repeat(64), name, at: Date.now() - at * D, ...(seen === undefined ? {} : { seen: Date.now() - seen * D }) })
writeFileSync(F, JSON.stringify({ on: false, work: true, phones: [ph('a', 'used', 90, 29), ph('b', 'unused', 90, 31), ph('c', 'never used', 31), ph('d', 'new', 1)] })); process.env.CORTEX_PHONE_FILE = F; process.env.CORTEX_DIR = T
const { phoneState } = await import('../phone.mjs'), s = phoneState(), names = s.phones.map((p) => p.name).join(), kept = JSON.parse(readFileSync(F, 'utf8')); rmSync(T, { recursive: true, force: true })
const ok = names === 'used,new' && kept.phones.length === 2 && s.work === true && !JSON.stringify(s).includes('a'.repeat(64)); console.log(ok ? 'phone-idle: passed' : 'FAIL  phone-idle: ' + names + ' work ' + s.work); process.exit(ok ? 0 : 1)
