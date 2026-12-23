---
name: tests
title: Tests
for: adding or repairing tests for behaviour that already exists
changes: true
---
## understand | understand | Understand the behaviour and what is tested today
must: true
principles: know-the-blast-radius, follow-the-house
skills: gitnexus-exploring, onelens, serviceops-dev
needs: Behaviour, Tested today, Missing
Under "Behaviour" say what the code must do, as a person using it would say it. Under "Tested today" give the tests that exist for it and how they are run.
Under "Missing" list the cases no test covers, the most costly first.

## tests | fix | Write the tests
must: true
principles: test-behavior-not-implementation, tests-never-touch-real-systems, reuse-before-you-write
skills: write-tests, test-module
needs: Test, Covers
Write the tests the way this project writes its tests, reusing its helpers and fixtures. Change no behaviour: a fault you find is reported, not fixed here.
Under "Test" give the files and test names. Under "Covers" say which missing case each one covers.

## prove | prove | Show that each test can fail
must: true
principles: show-it-failing-first, prove-it-works, honest-data
needs: Output, Fails when broken
Under "Output" paste the real run of the new tests. Under "Fails when broken" break the behaviour for a moment, paste the failing run, then put the code back.

## review | review | Read your own diff as a reviewer
must: true
principles: minimize-reader-load, subtract-before-you-add, propose-first-outside
skills: deep-review, review
needs: Diff read, Left for you
Read the whole diff as if someone else wrote it. Under "Diff read" give what you checked and corrected.
Under "Left for you" list the faults you found in the behaviour and what the lead must decide or press.
