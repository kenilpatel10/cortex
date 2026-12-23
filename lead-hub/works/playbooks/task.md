---
name: task
title: Task
for: any other job with a clear end, such as an upgrade, a setup, a script or a config change
changes: true
---
## understand | understand | Understand the job and what done means
must: true
principles: attack-the-premise, know-the-blast-radius, follow-the-house
skills: gitnexus-exploring, onelens, serviceops-dev
needs: Asked, Where, Done when
Under "Asked" say in your own words what must be true when this is finished, and whether the job as asked is the right one.
Under "Where" give the files, commands and settings it touches, per project. Under "Done when" write the checkable condition that says it is finished.

## plan | understand | Plan it as small steps
must: true
principles: sequence-verifiable-units, compare-before-committing, reuse-before-you-write
skills: gitnexus-impact-analysis
needs: Steps, Risks
Under "Steps" list the steps in order, each ending in something that can be checked. Say which other way you weighed and why this one.
Under "Risks" say what can break, who else uses what you touch, and how each step can be undone.

## do | fix | Do it, one step at a time
must: true
principles: smallest-change, make-operations-idempotent, boundary-discipline
skills: build-feature, frontend-dev, serviceops-dev
needs: Changed, Steps taken
Do the steps of your plan, checking each before the next. Commit on the local branch only.
Under "Changed" list each file and what changed. Under "Steps taken" list each step and how it was checked.

## prove | prove | Prove it against "Done when"
must: true
principles: prove-it-works, honest-data, tests-never-touch-real-systems
skills: playwright-verify
needs: Checked, Output
Check the "Done when" you wrote, on a local or pretend setup.
Under "Checked" give the exact steps or command. Under "Output" paste what really came out.

## review | review | Read your own diff as a reviewer
must: true
principles: minimize-reader-load, subtract-before-you-add, propose-first-outside
skills: deep-review, review, fix-standards, lead-review-server
needs: Diff read, Left for you
Read the whole diff as if someone else wrote it. Remove anything the job did not need.
Under "Diff read" give what you checked and corrected. Under "Left for you" list what the lead must decide or press.
