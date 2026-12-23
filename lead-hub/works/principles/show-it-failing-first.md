---
name: show-it-failing-first
when: a fault is reported, before any fix is written
check: The evidence shows the fault happening, with the exact steps or command and the output.
---
Reproduce the fault on the real surface before touching the code that might cause it.
Keep the reproduction as something that can be run again: a test, a script, or exact steps.
If you cannot reproduce it, say so and say what you tried. Do not fix what you have not seen fail.
The same reproduction is the proof later: it must fail before the fix and pass after it.
