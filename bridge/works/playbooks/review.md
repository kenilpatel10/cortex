---
name: review
title: Review
for: someone's branch or pull request to judge, without changing it
changes: false
---
## facts | understand | Gather the facts of the change
must: true
principles: guard-the-context-window, honest-data
skills: lead-review, lead-review-server, gitnexus-pr-review
needs: Change, Size, Owners
Do not change any file, post any comment or change any ticket.
Under "Change" say what the branch does. Under "Size" give commits, files and lines. Under "Owners" say whose code it rewrites.

## impact | understand | Find what depends on what it changes
must: true
principles: know-the-blast-radius
skills: gitnexus-impact-analysis, onelens
needs: Depends on, Callers updated
Under "Depends on" list callers of the changed code. Under "Callers updated" say for each whether the branch updated it.

## findings | review | Find and prove the problems
must: true
principles: prove-it-works, fix-root-causes, test-behavior-not-implementation
skills: deep-review, review-pr, review
needs: Findings, Not proven
Keep only what you can show with a concrete case: this input, this wrong result.
Under "Findings" list each with file, line, the failing case and a fix. Under "Not proven" list suspicions you could not show.

## verdict | review | Give the verdict
must: true
principles: honest-data, propose-first-outside
needs: Verdict, Left for you
Under "Verdict" write approve, approve with comments, or changes requested, and why. Under "Left for you" give the comment the lead could post.
