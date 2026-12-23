---
name: security
title: Security finding
for: a weakness someone could misuse
changes: true
---
## understand | understand | Understand the weakness and where it is reachable
must: true
principles: know-the-blast-radius, guard-the-context-window
skills: gitnexus-exploring, onelens, serviceops-dev
needs: Where, Reachable from, Depends on
Under "Where" give the code. Under "Reachable from" list every place untrusted input can reach it. Under "Depends on" list what uses that code.

## reproduce | reproduce | Show the attack working, locally
must: true
principles: show-it-failing-first, tests-never-touch-real-systems, honest-data
skills: playwright-verify, e2e-tests
needs: Steps, Output
Show the attack working on a local or pretend setup only. Never send an attack input to a shared or real server.
Under "Steps" give the exact input and steps. Under "Output" paste what really happened.

## fix | fix | Close it at the boundary
must: true
principles: boundary-discipline, fix-root-causes, reuse-before-you-write, smallest-change
skills: bugfix, frontend-dev, serviceops-dev
needs: Changed, Other places
Close it where the untrusted data enters, using the project's existing sanitiser or guard when there is one.
Under "Changed" list files. Under "Other places" list every other place with the same weakness, fixed or left.

## prove | prove | Prove the attack is blocked and valid input still works
must: true
principles: prove-it-works, experience-first
skills: playwright-verify
needs: Before, After, Still works
Under "Before" paste the attack working. Under "After" paste it blocked. Under "Still works" show that valid input of the same kind is still accepted.

## tests | prove | Leave a test with the attack input
principles: test-behavior-not-implementation
skills: write-tests, e2e-tests
needs: Test, Fails without the fix
Under "Test" give the file and test name. Under "Fails without the fix" paste the failing output with the fix taken out.
If the project has no way to test this, write result: skip and the reason.

## review | review | Read your own diff as a reviewer
must: true
principles: minimize-reader-load, propose-first-outside, encode-lessons-in-structure
skills: deep-review, review, lead-review-server
needs: Diff read, Left for you
Under "Diff read" give what you checked. Under "Left for you" list what the lead must decide or press, and what needs the backend or the proxy.
