---
name: performance
title: Performance
for: something measurably slow or heavy
changes: true
---
## baseline | reproduce | Measure it as it is
must: true
principles: explain-the-number, tests-never-touch-real-systems, honest-data
skills: perf-audit, lcp, inp, tbt
needs: Measure, Baseline, Target
Measure before reading code for guesses, on a local setup.
Under "Measure" give the exact command or steps. Under "Baseline" give the numbers with run count and spread. Under "Target" say what number would be good enough.

## limiter | reproduce | Find what limits it
must: true
principles: explain-the-number, fix-root-causes, attack-the-premise
skills: gitnexus-debugging
needs: Limiter, How I know
Under "Limiter" name what the time or memory goes to. Under "How I know" give the profile or counters that show it.

## change | fix | Make the cheapest change that reaches the target
must: true
principles: smallest-change, subtract-before-you-add, know-the-blast-radius
skills: frontend-dev, serviceops-dev
needs: Changed, Why this one
Try the cheapest idea first and stop when the target is met. Commit on the local branch only.
Under "Changed" list files. Under "Why this one" say what else was considered.

## prove | prove | Measure it again the same way
must: true
principles: prove-it-works, explain-the-number
needs: Before, After
Under "Before" give the baseline numbers. Under "After" give the new numbers, measured the same way, with run count and spread.

## review | review | Check nothing else changed
must: true
principles: test-behavior-not-implementation, propose-first-outside
skills: deep-review, review
needs: Diff read, Left for you
Run the existing tests for the touched area.
Under "Diff read" give what you checked. Under "Left for you" list what the lead must decide or press.
