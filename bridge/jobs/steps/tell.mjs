import { send } from '../local.mjs'
export default {
  kind: 'tell', stops: true, outside: 'nothing by itself', does: 'Types a further instruction into a terminal that is already open.',
  async run(j, s) { const w = await send(j.tile, s.detail); if (w) throw new Error(w); return 'Passed on.' },
}
