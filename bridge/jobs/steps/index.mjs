// Every step a job can have. One file each, in one shape:
//   kind     its name in a job's list            does     one sentence, in plain words
//   outside  what it touches beyond this computer
//   stops    true: when it fails, the steps after it are not tried
//   late     true: the list goes on while it is still getting ready
//   run(j, s)  does it; returns the line shown under the step, or throws with the reason
// To add one: write the file, add it here, and add a case to test/cases.mjs.
import ticket from './ticket.mjs'; import folder from './folder.mjs'; import server from './server.mjs'; import claude from './claude.mjs'
import tell from './tell.mjs'; import tfsnew from './tfsnew.mjs'; import tfsedit from './tfsedit.mjs'; import aos from './aos.mjs'; import teams from './teams.mjs'; import aosstart from './aosstart.mjs'; import cadence from './cadence.mjs'; import works from './works.mjs'; import review from './review.mjs'; import pract from './pract.mjs'
export const STEPS = Object.fromEntries([ticket, folder, server, claude, tell, tfsnew, tfsedit, aos, teams, aosstart, cadence, works, review, pract].map((s) => [s.kind, s]))
