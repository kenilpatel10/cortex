---
name: improvement
title: Improvement
for: new or changed behaviour
changes: true
---
## understand | understand | Understand what is asked and what is there
must: true
principles: know-the-blast-radius, follow-the-house, experience-first
skills: gitnexus-exploring, onelens, serviceops-dev, userstory-check
needs: Asked, Where, Depends on
Under "Asked" say in your own words what the person using it should be able to do afterwards.
Under "Where" give the code this touches. Under "Depends on" list what uses that code.

## shape | understand | Decide the shape
must: true
principles: shape-before-logic, redesign-from-first-principles, reuse-before-you-write, compare-before-committing
skills: gitnexus-impact-analysis, openspec-propose
needs: Shape, Reused, Done when
Under "Shape" name the data and the parts that change. Under "Reused" say what existing code you build on.
Under "Done when" write the checkable condition that says this is finished.

## build | fix | Build it in small steps
must: true
principles: sequence-verifiable-units, smallest-change, model-the-domain, boundary-discipline, make-operations-idempotent
skills: build-feature, frontend-dev, serviceops-dev
needs: Changed, Steps taken
Build it in small steps that each end in something checkable. Commit on the local branch only.
Under "Changed" list each file and what changed. Under "Steps taken" list the steps and how each was checked.

## prove | prove | Prove it against "Done when"
must: true
principles: prove-it-works, honest-data, tests-never-touch-real-systems, experience-first
skills: playwright-verify
needs: Checked, Output
Use it the way a person would, on a local or pretend setup, against the "Done when" you wrote.
Under "Checked" give the exact steps or command. Under "Output" paste what really came out.

## tests | prove | Leave tests for the new behaviour
principles: test-behavior-not-implementation
skills: write-tests, test-module
needs: Test, Output
Under "Test" give the files and test names. Under "Output" paste the run.
If the project has no way to test this, write result: skip and the reason.

## review | review | Read your own diff as a reviewer
must: true
principles: minimize-reader-load, subtract-before-you-add, propose-first-outside
skills: deep-review, review, fix-standards, lead-review-server
needs: Diff read, Left for you
Read the whole diff as if someone else wrote it. Remove anything the item did not need.
Under "Diff read" give what you checked and corrected. Under "Left for you" list what the lead must decide or press.
