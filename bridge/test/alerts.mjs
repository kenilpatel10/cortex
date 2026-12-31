// the alert rules on their own: team, repositories and switches. Uses a settings file of its own; nothing real is read or written.
import os from 'node:os'
import path from 'node:path'
import { rmSync } from 'node:fs'
const FILE = path.join(os.tmpdir(), `cortex-alerts-test-${process.pid}.json`); process.env.CORTEX_ALERTS_FILE = FILE
const { alertOk, alertSet, alertRules, samePerson, KINDS } = await import('../alert-rules.mjs')
let ok = 0, bad = 0; const t = (name, got, want) => { if (got === want) ok++; else { bad++; console.log('FAIL', name, 'got', got, 'want', want) } }
t('first use: everything rings', alertOk({ type: 'review.requested', repo: 'server', who: 'A B' }), true)
alertSet({ repos: ['frontend-vue3'] })
t('a pull request in a chosen repository rings', alertOk({ type: 'review.requested', repo: 'Frontend-Vue3' }), true)
t('a pull request elsewhere does not', alertOk({ type: 'review.requested', repo: 'server' }), false)
t('a review result elsewhere does not', alertOk({ type: 'lead.done', repo: 'server' }), false)
t('a pull request alert with no repository known still rings', alertOk({ type: 'lead.done' }), true)
t('the repository list does not touch other alerts', alertOk({ type: 'teams.msg', repo: 'server' }), true)
alertSet({ team: ['Pankaj Bhanderi', 'Asha'], teamOnly: true })
t('about a team member: rings', alertOk({ type: 'review.requested', repo: 'frontend-vue3', who: 'pankaj bhanderi' }), true)
t('a first name is enough', alertOk({ type: 'teams.msg', who: 'Pankaj' }), true)
t('about someone else: does not', alertOk({ type: 'review.requested', repo: 'frontend-vue3', who: 'Ravi Shah' }), false)
t('urgent comes through', alertOk({ type: 'teams.msg', who: 'Ravi Shah', always: true }), true)
t('your own things have no person and ring', alertOk({ type: 'pr.vote', repo: 'frontend-vue3' }), true)
alertSet({ teamOnly: false }); t('team rule off: everyone rings again', alertOk({ type: 'teams.msg', who: 'Ravi Shah' }), true); t('the team list is kept', alertRules().team.length, 2)
alertSet({ off: ['lead.started', 'not.a.kind'] }); t('a kind switched off', alertOk({ type: 'lead.started' }), false); t('others stay on', alertOk({ type: 'lead.done' }), true); t('unknown kinds are not stored', alertRules().off.length, 1)
t('an alert of a kind the settings do not list still rings', alertOk({ type: 'something.new' }), true)
t('same person: word order', samePerson('Bhanderi Pankaj', 'pankaj bhanderi'), true); t('different people', samePerson('Pankaj Shah', 'Pankaj Bhanderi'), false); t('every kind has a name', KINDS.every((k) => k.id && k.name && k.group), true)
rmSync(FILE, { force: true }); console.log(`${ok} of ${ok + bad} passed.`); process.exit(bad ? 1 : 0)
