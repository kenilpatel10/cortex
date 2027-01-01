// A pretend TFS and a pretend Lead Review Hub for the tests. Nothing here talks to the real ones. Every request is written to requests.log.
import http from 'node:http'; import { appendFileSync } from 'node:fs'
export function mock(dir) {
  let next = 60001; const made = [], log = (x) => appendFileSync(dir + '/requests.log', x + '\n')
  const KNOWN = { 37101: { 'System.Title': 'Login page keeps spinning', 'System.WorkItemType': 'Bug', 'System.State': 'Active', 'System.AreaPath': 'Proj\\Frontend', 'System.IterationPath': 'Proj\\Sprint 42', 'System.Description': '<div>It spins after the second try</div>' }, 37200: { 'System.Title': 'Export report as PDF', 'System.WorkItemType': 'User Story', 'System.State': 'New', 'System.AreaPath': 'Proj\\Reports', 'System.IterationPath': 'Proj\\Sprint 43' } }
  // the pretend hub's reviews: review 5 of pull request 722 is done; one started here is review 6, working until it is read three times; review 77 is of another pull request
  const H = { tri: { F3: { state: 'drop' } }, mine: [], active: null, reads: 0, posts: [], az: { reads: [], threads: [], votes: [], replies: [], status: [], patches: [], people: [], wi: [], approved: [] } }
  const F5 = [{ id: 'F2', severity: 'MINOR', title: 'Unused import', file: 'src/cart/a.js', line: 2 }, { id: 'F3', severity: 'MAJOR', title: 'DROPPED-BY-THE-LEAD' }, { id: 'F1', severity: 'BLOCKER', title: 'Total is wrong with two coupons', file: 'src/cart/total.js', line: 41, failure: 'Two coupons give a negative total.', fix: 'Clamp at zero.' }]
  const findings = () => [...F5, ...H.mine].map((f) => ({ ...f, triage: { state: H.tri[f.id]?.state || null, azureThreadId: H.tri[f.id]?.thread || null, custom: !!f.custom }, anchor: { state: f.id === 'F2' ? 'changed' : 'ok' } }))
  const rev = () => ({ active: H.active && ['queued', 'running'].includes(H.active.status) ? { id: 6, status: H.active.status, phase: H.active.phase, mode: H.active.mode } : null, last: { id: 5, status: 'done', verdict: 'CHANGES_REQUESTED', counts: { BLOCKER: 1, MAJOR: 0, MINOR: 1 } } })
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (c) => (b += c)); q.on('end', () => {
    const u = new URL(q.url, 'http://x'), p = u.pathname, J = (c, o) => { s.writeHead(c, { 'content-type': 'application/json' }); s.end(JSON.stringify(o)) }
    log(`${q.method} ${q.url} auth=${q.headers.authorization ? 'yes' : 'no'} ${q.method !== 'GET' ? b.slice(0, 2000) : ''}`)
    // the hub: open pull requests
    if (p === '/hub/api/prs') return J(200, [{ id: 722, repoId: 'r1', repoName: 'shop', title: 'Feature 50358: checkout total', source: 'feature/pr-branch', target: 'master', author: { name: 'Jay Shah' }, webUrl: 'https://dev.azure.com/Org/Proj/_git/shop/pullrequest/722', createdAt: '2026-12-20T09:00:00Z', mergeStatus: 'succeeded', isMyReview: true, workItemIds: [50358],
      reviewers: [{ name: 'Asha Rao', vote: 10, required: true }, { name: 'Dev Team', isGroup: true }, { name: 'Lead', vote: 0, isMe: true }], threads: { total: 2, active: 1, awaitingMe: 0 }, git: { ahead: 2, behind: 3, conflicts: [], size: { files: 4, additions: 120, deletions: 8 } }, review: rev() }, { id: 800, repoId: 'r2', repoName: 'not-on-this-computer', title: 'Other', source: 'feature/other', target: 'master' }])
    // one pull request in full: its description, its comment threads (one open, one closed, one written by the system) and the last review with what it found
    if (p === '/hub/api/prs/r1/722') return J(200, { id: 722, description: 'Fixes the checkout total when a coupon is used.\n<b>Tested</b> by hand.', review: rev() })
    if (p === '/hub/api/prs/r1/722/review' && q.method === 'POST') { const m = JSON.parse(b || '{}').mode; H.active = { status: 'running', phase: 'Reading the diff', mode: m }; H.reads = 0; return J(200, { id: 6, status: 'queued', phase: 'Queued', mode: m }) }
    if (p === '/hub/api/reviews/6' && H.active) { if (H.active.status === 'running' && ++H.reads > 3) H.active.status = 'done'; return J(200, { id: 6, repoId: 'r1', prId: 722, mode: H.active.mode, status: H.active.status, phase: H.active.phase, queuedAt: '2026-12-23T08:00:00Z', verdict: H.active.status === 'done' ? 'APPROVE' : null, counts: { BLOCKER: 0, MAJOR: 0, MINOR: 0 } }) }
    if (p === '/hub/api/reviews/6/cancel' && q.method === 'POST' && H.active) { H.active.status = 'cancelled'; return J(200, { id: 6, status: 'cancelled' }) }
    if (p === '/hub/api/reviews/77') return J(200, { id: 77, repoId: 'r2', prId: 800, status: 'done', findings: { findings: [] } })
    { const m = /^\/hub\/api\/reviews\/5\/findings(?:\/([\w.:-]+))?$/.exec(p)
      if (m && q.method === 'PUT') { if (!findings().some((f) => f.id === m[1])) return J(404, { message: 'Finding not found' }); H.tri[m[1]] = { ...H.tri[m[1]], state: JSON.parse(b).state }; return J(200, {}) }
      if (m && q.method === 'POST') { const x = JSON.parse(b); if (!x.title) return J(400, { message: 'title is required' }); const f = { id: 'L' + (H.mine.length + 1), custom: true, ...x }; H.mine.push(f); H.tri[f.id] = { state: 'keep' }; return J(200, f) } }
    if (p === '/hub/api/reviews/5/post-preview') return J(200, { reviewId: 5, stale: false, currentVote: 0, suggestedVote: -5, me: { id: 'me', name: 'Lead' }, resolve: [],
      items: findings().filter((f) => f.triage.state !== 'drop').map((f) => ({ key: f.id, severity: f.severity, title: f.title, file: f.file || null, line: f.line || null, inline: !!f.file, outdated: f.anchor.state === 'changed', alreadyPosted: f.triage.azureThreadId, state: f.triage.state, content: '**' + f.severity + '** ' + f.title })) })
    if (p === '/hub/api/reviews/5/post' && q.method === 'POST') { const x = JSON.parse(b); if (x.confirm !== true) return J(400, { message: 'Posting needs confirm: true' }); H.posts.push(x); const out = x.keys.map((k, i) => { H.tri[k] = { ...H.tri[k], thread: 900 + H.posts.length * 10 + i }; return { key: k, ok: true, threadId: H.tri[k].thread } }); if (x.vote !== null) out.push({ key: 'vote', ok: true, vote: x.vote }); return J(200, { results: out, webUrl: 'x' }) }
    if (p === '/hub/api/prs/r1/722/threads') return J(200, { threads: [{ id: 1, status: 'active', file: 'src/cart/total.js', line: 41, updatedAt: '2026-12-22T10:00:00Z', comments: [{ author: { name: 'Asha Rao' }, content: 'Rounding is done twice here.' }, { author: { name: 'Jay Shah' }, content: 'Will fix.' }] }, { id: 2, status: 'fixed', comments: [{ author: { name: 'Asha Rao' }, content: 'CLOSED-THREAD-TEXT' }] }], activity: [] })
    if (p === '/hub/api/reviews/5') return J(200, { id: 5, repoId: 'r1', prId: 722, mode: 'full', status: 'done', verdict: 'CHANGES_REQUESTED', endedAt: '2026-12-21T12:00:00Z', findings: { verdict: 'CHANGES_REQUESTED', findings: findings(), suggestions: [{ id: 'S1', kind: 'reuse', title: 'Use formatMoney() instead of a new helper', file: 'src/cart/total.js', line: 12, existing: 'src/utils/money.js:4 formatMoney()', detail: 'The new helper repeats it.', effort: 'S' }] } })
    if (p.startsWith('/hub/')) return J(200, {})
    // GitHub
    if (p.startsWith('/gh/') && q.headers.authorization !== 'Bearer GH-TOKEN-1') return J(401, { message: 'Bad credentials' })
    if (p === '/gh/user') return J(200, { login: 'asha' })
    if (p === '/gh/repos/acme/shop/pulls') return J(200, [{ number: 7, title: 'Fix the total', html_url: 'http://gh.example.test/acme/shop/pull/7', user: { login: 'jay' }, draft: true, updated_at: '2026-12-20T10:00:00Z' }])
    if (p === '/gh/repos/acme/shop/issues') return J(200, [{ number: 7, title: 'Fix the total', html_url: 'x', pull_request: {}, updated_at: '2026-12-20T10:00:00Z' }, { number: 9, title: 'Cart is slow', html_url: 'http://gh.example.test/acme/shop/issues/9', user: { login: 'mira' }, labels: [{ name: 'bug' }, { name: 'cart' }], updated_at: '2026-12-21T10:00:00Z' }])
    // Azure DevOps read directly: three open pull requests (one a draft), with threads, a build rule and a linked ticket. A token that is not the pretend one is refused
    // a ticket asked about at the organisation, as the link of a pull request to a ticket does: what would be written is kept to be asked about
    if (p === '/Org/_apis/wit/workitems/37102' && q.method === 'GET') return J(200, { id: 37102, relations: [{ rel: 'System.LinkTypes.Hierarchy-Reverse', url: 'x' }] })
    if (p === '/Org/_apis/wit/workitems/37101' && q.method === 'GET') return J(200, { id: 37101, relations: [{ rel: 'Related', url: 'x' }, { rel: 'ArtifactLink', url: 'vstfs:///Git/PullRequestId/pid-1%2fr9%2f901' }] })
    if (/^\/Org\/_apis\/wit\/workitems\/3710[12]$/.test(p) && q.method === 'PATCH') { H.az.wi.push({ id: p.slice(-5), ops: JSON.parse(b), type: q.headers['content-type'] }); return J(200, { id: +p.slice(-5) }) }
    if (p.startsWith('/Org/') && /\/_apis\/(git|policy)\//.test(p)) {
      if (q.headers.authorization !== 'Basic ' + Buffer.from(':pretend-token').toString('base64')) return J(401, {})
      const at = `http://${q.headers.host}/Org/pid-1/_apis/git/repositories/r9/pullRequests/`, who = (id, displayName, x) => ({ id, displayName, ...x })
      const pr = (n, title, by, x) => ({ pullRequestId: n, title, status: 'active', createdBy: who(by, by === 'me-1' ? 'Test Lead' : 'Jay Shah'), creationDate: '2026-12-20T08:00:00Z', sourceRefName: 'refs/heads/feature/x' + n, targetRefName: 'refs/heads/master', mergeStatus: 'succeeded', isDraft: false, lastMergeSourceCommit: { commitId: 'c' + n }, reviewers: [], url: at + n, repository: { id: 'r9', name: 'web shop', project: { id: 'pid-1', name: 'Proj' } }, ...x })
      if (p === '/Org/Proj/_apis/git/pullrequests') return J(200, { value: +u.searchParams.get('$skip') > 0 ? [] : [
        pr(901, 'Cart total is wrong', 'jay-1', { mergeStatus: 'conflicts', reviewers: [who('me-1', 'Test Lead', { vote: 0, isRequired: true }), who('g-1', 'Dev Team', { vote: 0, isContainer: true }), who('asha-1', 'Asha Rao', { vote: 10 })] }),
        pr(902, 'Draft: new header', 'jay-1', { isDraft: true }), pr(903, 'My own change', 'me-1', { reviewers: [who('asha-1', 'Asha Rao', { vote: -5 })] })] })
      const c = (id, content, x) => ({ author: who(id, id === 'me-1' ? 'Test Lead' : 'Jay Shah'), content, commentType: 'text', ...x })
      // what a review of 901 reads (the commits it compares, the files, their text before and after) and what it may write (a comment thread, your vote): both are kept to be asked about
      if (/\/r9\/pullRequests\/90[13]\/iterations$/.test(p)) return J(200, { value: [{ id: 1, commonRefCommit: { commitId: 'base1' }, sourceRefCommit: { commitId: 'c901' } }] })
      if (/\/r9\/pullRequests\/90[13]\/iterations\/1\/changes$/.test(p)) return J(200, { changeEntries: [{ changeType: 'edit', item: { path: '/src/cart/total.js' } }, { changeType: 'add', item: { path: '/src/cart/util.js' } }, { changeType: 'edit', item: { path: '/package-lock.json' } }, { changeType: 'edit', item: { path: '/src', isFolder: true } }] })
      if (p === '/Org/pid-1/_apis/git/repositories/r9/items') { const f = u.searchParams.get('path'), v = u.searchParams.get('versionDescriptor.version'); H.az.reads.push(f + '@' + v)
        return f === '/src/cart/total.js' ? J(200, { path: f, content: v === 'base1' ? 'export const total = (l) =>\n  round(sum(l))\n' : 'export const total = (l) =>\n  round(round(sum(l)))\n' }) : f === '/src/cart/util.js' && v === 'c901' ? J(200, { path: f, content: 'export const unused = 1\n' }) : J(404, {}) }
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/threads' && q.method === 'POST') { const x = JSON.parse(b); H.az.threads.push(x); return J(200, { id: 500 + H.az.threads.length }) }
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/reviewers/me-1' && q.method === 'PUT') { H.az.votes.push(JSON.parse(b).vote); return J(200, { id: 'me-1', vote: JSON.parse(b).vote }) }
      if (p === '/Org/_apis/git/az-written') return J(200, H.az)
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/threads/1/comments' && q.method === 'POST') { H.az.replies.push(JSON.parse(b).content); return J(200, { id: 3 }) }
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/threads/1' && q.method === 'PATCH') { H.az.status.push(JSON.parse(b).status); return J(200, { id: 1 }) }
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/threads') return J(200, { value: [
        { id: 1, status: 'active', lastUpdatedDate: '2026-12-22T10:00:00Z', threadContext: { filePath: '/src/cart/total.js', rightFileStart: { line: 41 } }, comments: [c('me-1', 'Rounding is done twice here.'), c('jay-1', 'Will fix.')] },
        { id: 2, status: 'fixed', lastUpdatedDate: '2026-12-21T10:00:00Z', comments: [c('jay-1', 'Renamed the helper.')] },
        { id: 3, lastUpdatedDate: '2026-12-20T10:00:00Z', comments: [c('jay-1', 'Jay Shah voted 10', { commentType: 'system' })] }] })
      if (/pullRequests\/90[13]\/threads$/.test(p)) return J(200, { value: [] })
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/commits') return J(200, { value: [{ commitId: 'c901abcdef', comment: 'Fix the cart total\n\nlonger text', author: { name: 'Jay Shah', date: '2026-12-21T09:00:00Z' } }] })
      if (p === '/Org/pid-1/_apis/git/repositories/r9/commits/c901abcdef/changes') return J(200, { changes: [{ item: { path: '/src/cart', isFolder: true } }, { item: { path: '/src/cart/total.js' } }] })
      if (p === '/Org/pid-1/_apis/git/repositories/r9/commits') return J(200, { value: u.searchParams.get('searchCriteria.itemPath') === '/src/cart/total.js' ? [{ author: { name: 'Asha Rao', date: '2026-11-01T09:00:00Z' } }, { author: { name: 'Asha Rao', date: '2026-10-01T09:00:00Z' } }, { author: { name: 'Jay Shah', date: '2026-09-01T09:00:00Z' } }] : [] })
      if (p === '/Org/pid-1/_apis/policy/evaluations') return J(200, { value: /%2F901(&|$)/.test(u.search) ? [{ status: 'rejected', configuration: { type: { displayName: 'Build' } } }, { status: 'approved', configuration: { type: { displayName: 'Comment requirements' } } }] : [{ status: 'approved', configuration: { type: { displayName: 'Build' } } }] })
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/workitems') return J(200, { value: [{ id: '37101' }] })
      // managing a pull request: each thing that would be written is kept to be asked about, and nothing else happens
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901' && q.method === 'PATCH') { const x = JSON.parse(b); H.az.patches.push(x); return x.status === 'completed' && x.lastMergeSourceCommit?.commitId !== 'c901' ? J(409, { message: 'The source commit is not the newest one.' }) : J(200, { pullRequestId: 901, status: x.status || 'active' }) }
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901/reviewers/asha-1' && ['PUT', 'DELETE'].includes(q.method)) { H.az.people.push(q.method + ' ' + (b || '')); return J(200, { id: 'asha-1' }) }
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/903/reviewers/me-1' && q.method === 'PUT') { H.az.approved.push(JSON.parse(b).vote); return J(200, { id: 'me-1' }) }
      if (/pullRequests\/90[13]\/workitems$/.test(p)) return J(200, { value: [] })
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/901') return J(200, pr(901, 'Cart total is wrong', 'jay-1', { description: 'Fixes the cart total.' }))
      if (p === '/Org/pid-1/_apis/git/repositories/r9/pullRequests/903') return J(200, pr(903, 'My own change', 'me-1', {}))
      return J(404, {})
    }
    // TFS
    if (p === '/Org/_apis/connectionData' && q.headers.authorization !== 'Basic ' + Buffer.from(':pretend-token').toString('base64')) return J(401, {})
    if (p === '/Org/_apis/connectionData') return J(200, { authenticatedUser: { id: 'me-1', providerDisplayName: 'Test Lead', properties: { Account: { $value: 'lead@example.test' } } } })
    if (p.endsWith('/_apis/wit/workitemtypes')) return J(200, { value: ['Bug', 'Task', 'User Story', 'Feature', 'Improvement', 'Epic', 'Test Case'].map((name) => ({ name })) })
    if (p.endsWith('/_apis/wit/wiql')) return J(200, { workItems: /Twin title/.test(b) ? [{ id: 59999 }] : /@Me|FixVersion/.test(b) ? [{ id: 37101 }, { id: 37200 }] : /AssignedTo\] = 'Jay Shah'/.test(b) ? [{ id: 37101 }] : [] })
    // a pretend Cadence: a manager who sees two members. Jay planned a day and wrote a standup; Mina planned nothing
    if (p.startsWith('/cad/') && q.headers.cookie !== 'cad=1') return J(401, {})
    if (p === '/cad/api/auth/session') return J(200, { user: { id: 'u0', name: 'Test Lead', role: 'MANAGER' } })
    if (p === '/cad/api/users') return J(200, [{ id: 'u1', name: 'Jay  Shah', role: 'MEMBER' }, { id: 'u2', name: 'Mina Patel', role: 'MEMBER' }, { id: 'u0', name: 'Test Lead', role: 'MANAGER' }])
    if (p === '/cad/api/categories') return J(200, [{ id: 'c1', name: 'Development' }])
    if (p === '/cad/api/tasks' && u.searchParams.get('scope') === 'overdue') return J(200, u.searchParams.get('userId') === 'u1' ? [{ title: 'Write the release note', date: '2026-12-19T00:00:00Z', status: 'TODO' }] : [])
    if (p === '/cad/api/tasks') return J(200, u.searchParams.get('userId') === 'u1' ? [{ id: 't1', title: 'Checkout total fix', status: 'DONE', estimatedHours: 3, actualHours: 2.5, categoryId: 'c1' }, { id: 't2', title: 'Review comments on PR 722', status: 'IN_PROGRESS', estimatedHours: 2, categoryId: 'c1' }, { id: 't3', title: 'Hotfix call', status: 'TODO', estimatedHours: 1, unplanned: true }] : [])
    if (p === '/cad/api/standup') return J(200, u.searchParams.get('userId') === 'u1' ? [{ submittedAt: '2026-12-23T04:00:00Z', items: [{ type: 'TODAY', text: 'Finish the checkout fix' }, { type: 'BLOCKER', text: 'Waiting for the API change' }] }] : [])
    if (/\/_apis\/wit\/workitems$/i.test(p) && q.method === 'GET') return J(200, { value: String(u.searchParams.get('ids') || '').split(',').filter((i) => KNOWN[i]).map((i) => ({ id: +i, fields: KNOWN[i] })) })
    let m = /\/_apis\/wit\/workitems\/(\d+)(\/updates)?$/i.exec(p)
    if (/\/_apis\/IdentityPicker\/Identities$/i.test(p) && q.method === 'POST') { const w = String(JSON.parse(b).query || '').toLowerCase(), all = [{ displayName: 'Pankaj Bhanderi', mail: 'pankaj@example.test' }, { displayName: 'Jay Shah', mail: 'jay@example.test' }, { displayName: 'Mina Patel', mail: 'mina@example.test' }, { displayName: 'Ravi Patel', mail: 'ravi@example.test' }]; return J(200, { results: [{ identities: all.filter((i) => w.split(/\s+/).some((x) => x.length > 2 && i.displayName.toLowerCase().includes(x.slice(0, 5)))) }] }) }
    if (/\/_apis\/projects\/[^/]+\/teams$/i.test(p)) return J(200, { value: [{ id: 'all', name: 'Shop Team' }, { id: 'qa', name: 'QA Team' }] })
    if (/\/teams\/(all|qa)\/members$/i.test(p)) return J(200, { value: (/qa/.test(p) ? ['Mina Patel', 'Ravi Patel'] : ['Jay Shah', 'Mina Patel']).map((n) => ({ identity: { id: 'id-' + n.split(' ')[0], displayName: n, uniqueName: n.split(' ')[0] + '@example.test' } })) })
    if (/\/_apis\/wit\/workitemtypes\/[^/]+\/states$/i.test(p)) return J(200, { value: ['New', 'Active', 'Resolved', 'Closed'].map((name) => ({ name })) })
    if (m && !m[2] && q.method === 'DELETE') { const i = made.findIndex((x) => x.id === +m[1]); if (i < 0) return J(404, { message: 'not found' }); made.splice(i, 1); log('REMOVED ' + m[1]); return J(200, { id: +m[1] }) }
    if (/\/_apis\/wit\/classificationnodes\/iterations$/i.test(p)) return J(200, { name: 'Proj', children: [{ name: 'Sprint 42' }, { name: 'Sprint 43' }] })
    if (/\/_apis\/wit\/workitems\/\d+\/comments$/i.test(p)) return J(200, { comments: [] })
    if (m && !m[2] && q.method === 'PATCH') {
      const f = KNOWN[m[1]] || made.find((x) => x.id === +m[1])?.fields; if (!f) return J(404, { message: 'not found' }); if (q.headers['content-type'] !== 'application/json-patch+json') return J(415, { message: 'bad content type' })
      const ops = JSON.parse(b), who = ops.find((o) => o.path === '/fields/System.AssignedTo')?.value
      if (who && !/example\.test|Jay Shah/.test(who)) return J(400, { message: `TF401326: Invalid field status 'InvalidIdentity' for field 'System.AssignedTo'. The identity value '${who}' is an unknown identity.` })
      const after = { ...f }; for (const o of ops) if (o.path.startsWith('/fields/')) after[o.path.slice(8)] = o.value
      if (u.searchParams.get('validateOnly') !== 'true') { if (!KNOWN[m[1]]) Object.assign(f, after); log('EDITED ' + JSON.stringify({ id: +m[1], ops })) }
      return J(200, { id: +m[1], fields: after })
    }
    if (m && q.method === 'GET') { if (m[2]) return J(200, { value: [] }); const f = KNOWN[m[1]] || made.find((x) => x.id === +m[1])?.fields; return f ? J(200, { id: +m[1], fields: f }) : J(404, { message: 'not found' }) }
    m = /\/_apis\/wit\/workitems\/\$(.+)$/.exec(decodeURIComponent(p))
    if (m && q.method === 'POST') {
      if (q.headers['content-type'] !== 'application/json-patch+json') return J(415, { message: 'bad content type' })
      const ops = JSON.parse(b), f = {}; for (const o of ops) if (o.path.startsWith('/fields/')) f[o.path.slice(8)] = o.value
      if (/read only token/i.test(f['System.Title'])) return J(403, { message: 'denied' })
      if (m[1] === 'User Story' && !f['Custom.FixVersion']) return J(400, { message: 'TF401320: Rule Error for field Fix Version. Error code: Required, InvalidEmpty.' })
      if (f['System.AssignedTo'] && !/example\.test|Jay Shah/.test(f['System.AssignedTo'])) return J(400, { message: `TF401326: Invalid field status 'InvalidIdentity' for field 'System.AssignedTo'. The identity value '${f['System.AssignedTo']}' is an unknown identity.` })
      f['System.WorkItemType'] = m[1]; f['System.State'] = 'New'
      if (u.searchParams.get('validateOnly') === 'true') return J(200, { id: -1, fields: f })
      const it = { id: next++, fields: f, relations: ops.filter((o) => o.path === '/relations/-').map((o) => o.value) }; made.push(it); log('CREATED ' + JSON.stringify(it)); return J(200, it)
    }
    J(404, { message: 'no such route ' + p })
  }) })
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ port: srv.address().port, made, close: () => srv.close() })))
}
