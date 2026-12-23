---
name: migrate-callers-then-delete
when: replacing a function, component or API with a new one
check: Every caller uses the new one and the old one is deleted in the same piece of work.
---
Move every caller to the new thing and delete the old one together.
Do not leave both alive "for now": two ways to do one thing is where the next bug comes from.
If a caller cannot move yet, name it and say why.
