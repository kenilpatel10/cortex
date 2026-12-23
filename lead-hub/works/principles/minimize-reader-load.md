---
name: minimize-reader-load
when: code is hard to follow, or a change adds a layer
check: A new reader can answer "where does this value come from?" in under half a minute.
---
Count the layers between a question and its answer, and the changing state a reader must hold in their head.
Inline wrappers that have one caller and functions that only pass through. Narrow the scope of state.
If a change made the code harder to follow, undo it.
