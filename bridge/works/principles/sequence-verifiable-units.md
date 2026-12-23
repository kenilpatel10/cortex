---
name: sequence-verifiable-units
when: work has more than one step
check: Each step ended in something checkable, and the next did not start before it passed.
---
Split the work into small units that each end in a state you can check.
Do not move on while the current unit is not green, even when a tool made the edits.
Order commits so the history proves itself: the failing test first, then the fix.
