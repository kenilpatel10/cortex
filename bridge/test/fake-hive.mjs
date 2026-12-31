// A pretend Hivemind for the tests: answers the few `hive ctl` commands Cortex uses, opens nothing, and writes down every call.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
const dir = process.env.FAKE_HIVE_DIR, a = process.argv.slice(2), has = (...w) => w.every((x) => a.includes(x)), opt = (n) => a.find((x) => x.startsWith(`--${n}=`))?.slice(n.length + 3)
const file = dir + '/tiles.json', tiles = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
appendFileSync(dir + '/hive.log', JSON.stringify(a) + '\n')
const out = (o) => { console.log(JSON.stringify(o)); process.exit(0) }
if (a[0] === 'ctl' && existsSync(dir + '/closed')) { console.error(JSON.stringify({ error: { code: 'UNAVAILABLE', message: 'not running' } })); process.exit(3) } // the Hivemind app is closed
if (has('list-workspaces')) out({ workspaces: [{ repo: process.env.FAKE_HIVE_REPO, title: 'shop' }] })
if (has('agents', 'list')) out({ agents: [{ id: 'claude', error: null, disabled: false, found: '/bin/claude' }] })
if (has('sessions')) out({ agent: 'claude', resumable: true, sessions: [{ id: '11111111-2222-3333-4444-555555555555', title: 'Old work', updated: 1700000000000 }] })
if (has('tiles')) out({ tiles: tiles.map((t) => ({ tile: t.tile, name: t.name, kind: 'agent', agent: 'claude', frame: 'frame-shop', state: 'idle' })) })
if (has('agents')) out({ agents: tiles.map((t) => ({ tile: t.tile, name: t.name, state: 'idle', line: 'waiting', since: t.at, session: '' })) })
if (has('frames')) out({ frames: [{ id: 'frame-shop', name: 'shop' }, { id: 'frame-notes', name: 'notes' }] })
if (has('frame', 'add')) { if (process.env.FAKE_HIVE_FORBID && opt('folder') !== process.env.FAKE_HIVE_REPO) { console.error('FORBIDDEN: folder is outside the workspace'); process.exit(1) } out({ frame: 'frame-' + tiles.length }) }
if (has('spawn')) { const t = { tile: 'tile-test-' + (tiles.length + 1), name: opt('name') || '', at: Date.now() }; tiles.push(t); writeFileSync(file, JSON.stringify(tiles)); out({ tile: t.tile }) }
out({ ok: true })
