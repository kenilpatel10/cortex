---
name: prove-it-works
when: before saying anything is done
check: The evidence holds the real command or steps and their real output, from the real thing.
---
Check the real artifact: run the feature, read the actual value back, walk the screen, read your own diff.
"It compiles", "the tests are green" and "I changed the line" are not proof on their own. The check must match the change.
If a check fails, first suspect the way you observed it, then the code.
Script the check when you can, so it can be run again by anyone.
