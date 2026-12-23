---
name: refactor
title: Refactor
for: a change of structure that must not change behaviour
changes: true
---
## understand | understand | Understand the code and who uses it
must: true
principles: know-the-blast-radius, follow-the-house
skills: gitnexus-impact-analysis, gitnexus-refactoring, onelens
needs: Where, Depends on
Under "Where" give the code to restructure. Under "Depends on" list every caller and importer.

## pin | reproduce | Pin today's behaviour
must: true
principles: test-behavior-not-implementation, tests-never-touch-real-systems
skills: write-tests, test-module
needs: Pin, Output
Before changing anything, have a test or a script that records what the code does today. Type checks and lint are not a pin.
Under "Pin" give the file or command. Under "Output" paste its passing run.

## target | understand | Name the target shape
must: true
principles: minimize-reader-load, model-the-domain, subtract-before-you-add
needs: Missing today, Target
Under "Missing today" say what structure is lacking. Under "Target" describe the shape afterwards in a few lines.

## move | fix | Move in small steps
must: true
principles: sequence-verifiable-units, migrate-callers-then-delete, build-the-lever, subtract-before-you-add
skills: gitnexus-refactoring, migrate-component
needs: Changed, Steps taken
Delete dead code first. Then move in small steps, keeping the pin green after each. Move every caller and delete the old code in the same work.
Under "Changed" list files. Under "Steps taken" list each step and the pin result after it.

## prove | prove | Prove the behaviour is unchanged
must: true
principles: prove-it-works, honest-data
skills: playwright-verify
needs: Before, After
Under "Before" paste the pin's output from before. Under "After" paste it now. They must match.

## review | review | Check it is easier to read
must: true
principles: minimize-reader-load, propose-first-outside
skills: deep-review, review
needs: Diff read, Left for you
If the code is not easier to follow than before, undo the change and say so.
Under "Diff read" say what got simpler. Under "Left for you" list what the lead must decide or press.
