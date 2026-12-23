---
name: docs
title: Docs
for: writing or correcting a readme, a guide or other documentation
changes: true
---
## understand | understand | Understand the reader and what is written today
must: true
principles: experience-first, guard-the-context-window
skills: gitnexus-exploring, onelens, serviceops-product
needs: Reader, Written today, Missing
Under "Reader" say who reads this and what they must be able to do after reading. Under "Written today" give the files that already cover it.
Under "Missing" say what is absent, out of date or wrong.

## write | fix | Write it
must: true
principles: minimize-reader-load, subtract-before-you-add, follow-the-house
needs: Changed, Why this shape
Write for that reader, in the form this project's other documents use. Correct the existing page before adding a new one.
Under "Changed" list each file and what changed. Under "Why this shape" say why it is ordered and sized this way.

## prove | prove | Check every statement against the code
must: true
principles: honest-data, prove-it-works
needs: Checked, Output
Run every command the text gives and open every path it names, on a local or pretend setup.
Under "Checked" list each statement and where you confirmed it. Under "Output" paste what the commands really printed.

## review | review | Read it as the reader
must: true
principles: minimize-reader-load, propose-first-outside
needs: Diff read, Left for you
Read the whole diff as the reader you named. Under "Diff read" give what you checked and corrected.
Under "Left for you" list what you could not confirm and what the lead must decide or press.
