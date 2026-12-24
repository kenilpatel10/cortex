// GitHub: the open pull requests and issues of the repositories you name. Read only.
// The token is sent to the GitHub address below and nowhere else.
import { getJson } from './_lib.mjs'

const base = (cfg) => String(cfg.url || 'https://api.github.com').replace(/\/+$/, '')
const head = (cfg) => ({ accept: 'application/vnd.github+json', authorization: 'Bearer ' + cfg.token })
const repos = (cfg) => { const l = String(cfg.repos || '').split(/[\s,]+/).filter(Boolean), bad = l.find((r) => !/^[\w.-]+\/[\w.-]+$/.test(r)); if (bad) throw new Error(`“${bad}” is not a repository name. Write it as owner/name.`); return l.slice(0, 15) }
const each = async (cfg, what, row) => (await Promise.all(repos(cfg).map(async (r) => (await getJson(`${base(cfg)}/repos/${r}/${what}?state=open&per_page=50`, { headers: head(cfg) }) || []).map((x) => row(x, r))))).flat().filter(Boolean).sort((a, b) => String(b.updated).localeCompare(String(a.updated)))

export default {
  id: 'github', name: 'GitHub', icon: 'pr', what: 'Open pull requests and issues of the repositories you name, read only',
  open: (cfg) => ({ label: 'Open the token page', url: (cfg.url && /^https?:\/\//.test(cfg.url) ? cfg.url.replace(/\/api\/v3\/?$/, '').replace(/\/+$/, '') : 'https://github.com') + '/settings/tokens/new?description=Cortex&scopes=repo,read:org' }),
  fields: [
    { k: 'repos', label: 'Repositories', ph: 'owner/name, owner/other', help: 'With commas. Up to 15' },
    { k: 'token', label: 'Personal access token', secret: true, help: 'On GitHub: Settings, Developer settings, Personal access tokens. Read access to pull requests and issues is enough' },
    { k: 'url', label: 'API address', ph: 'https://api.github.com', url: true, optional: true, help: 'Leave empty for github.com. For GitHub Enterprise: https://your-server/api/v3' },
  ],
  async check(cfg) { repos(cfg); const u = await getJson(base(cfg) + '/user', { headers: head(cfg) }); return { ok: !!u?.login, text: u?.login ? 'Signed in as ' + u.login : 'GitHub did not say who you are.' } },
  lists: [
    { id: 'pulls', title: 'Open pull requests', empty: 'No open pull request',
      columns: [{ k: 'title', label: 'Title', type: 'link', href: 'url' }, { k: 'repo', label: 'Repository' }, { k: 'author', label: 'Author' }, { k: 'state', label: 'State', type: 'badge' }, { k: 'updated', label: 'Updated', type: 'ago' }],
      rows: (cfg) => each(cfg, 'pulls', (x, r) => ({ title: `#${x.number} ${x.title}`, url: x.html_url, repo: r, author: x.user?.login || '', state: x.draft ? 'Draft' : 'Open', updated: x.updated_at })) },
    { id: 'issues', title: 'Open issues', empty: 'No open issue',
      columns: [{ k: 'title', label: 'Title', type: 'link', href: 'url' }, { k: 'repo', label: 'Repository' }, { k: 'author', label: 'Author' }, { k: 'labels', label: 'Labels' }, { k: 'updated', label: 'Updated', type: 'ago' }],
      rows: (cfg) => each(cfg, 'issues', (x, r) => (x.pull_request ? null : { title: `#${x.number} ${x.title}`, url: x.html_url, repo: r, author: x.user?.login || '', labels: (x.labels || []).map((l) => l.name || l).join(', '), updated: x.updated_at })) },
  ],
}
