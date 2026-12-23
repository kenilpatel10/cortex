---
name: bug
title: Bug
for: something that works wrongly
changes: true
---
## understand | understand | Understand the report and the code
must: true
principles: know-the-blast-radius, guard-the-context-window, follow-the-house
skills: gitnexus-debugging, onelens, serviceops-dev
needs: Where, Depends on
Read the item, then find where this behaviour lives in the code. Read the project's own instructions file.
Under "Where" give the files and lines. Under "Depends on" list what calls or uses that code.

## reproduce | reproduce | Show it failing
must: true
principles: show-it-failing-first, tests-never-touch-real-systems, honest-data
skills: playwright-verify, test-fail-rca
needs: Steps, Output
Make the fault happen on a local or pretend setup, and keep it as something that can be run again.
Under "Steps" give the exact command or steps. Under "Output" paste what really came out.
If it cannot be reproduced, write result: blocked and say what you tried.

## cause | reproduce | Find where it first goes wrong
must: true
principles: fix-root-causes, attack-the-premise
skills: gitnexus-debugging, test-fail-rca
needs: Cause, How I know
Follow the fault back to the first place the system goes wrong. A guess is not a cause: confirm it with real values.
Under "Cause" give the file and line and what is wrong there. Under "How I know" give the observation that confirms it.

## fix | fix | Fix it at the cause
must: true
principles: fix-root-causes, smallest-change, subtract-before-you-add, reuse-before-you-write
skills: bugfix, serviceops-dev, frontend-dev
needs: Changed, Why this size
Change the code at the cause. Fix the same mistake elsewhere, or list where you left it.
Under "Changed" list each file and what changed. Under "Why this size" say why nothing smaller would do.
Commit on the local branch only.

## prove | prove | Prove it on the same reproduction
must: true
principles: prove-it-works, honest-data, tests-never-touch-real-systems
skills: playwright-verify
needs: Before, After
Run the very same reproduction again.
Under "Before" paste the failing output from before the fix. Under "After" paste the output now.

## tests | prove | Leave a test that guards it
principles: test-behavior-not-implementation, sequence-verifiable-units
skills: write-tests, test-module
needs: Test, Fails without the fix
Add or extend a test that fails without the fix and passes with it.
Under "Test" give the file and the test's name. Under "Fails without the fix" paste its failing output with the fix taken out.
If the project has no way to test this, write result: skip and the reason.

## review | review | Read your own diff as a reviewer
must: true
principles: minimize-reader-load, propose-first-outside, encode-lessons-in-structure
skills: deep-review, review, lead-review-server
needs: Diff read, Left for you
Read the whole diff once more as if someone else wrote it. Remove anything the item did not need.
Under "Diff read" give what you checked and anything you corrected. Under "Left for you" list what the lead must decide or press (push, pull request, ticket), and any lesson that should become a check.
