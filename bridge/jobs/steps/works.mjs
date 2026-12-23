import { prepare } from '../../works/prepare.mjs'
export default {
  kind: 'works', stops: true, outside: 'nothing: it writes one folder that git ignores, inside the work folder',
  does: 'Writes the item\'s playbook file (its steps, the principles they name, how to report each step, the limits) where the Claude terminal will read it.',
  run: (j) => prepare(j),
}
