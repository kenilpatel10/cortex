---
name: shape-before-logic
when: starting anything new, before writing logic
check: The evidence names the data shape and where it is read and written, before any logic.
---
Decide the core data shapes first and trace how they are read and written.
Before two things share state, keep them apart unless nothing can go wrong.
Lay down the shared groundwork first, in small steps others can build on.
