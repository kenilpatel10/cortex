---
name: subtract-before-you-add
when: adding, refactoring or rewriting
check: Dead code, unused checks and stale references in the touched area are removed or listed.
---
Before building, remove what is dead in the area you touch: unused code, checks that can never fire, references to things that are gone.
Do not add guards or validation the item does not call for, "just in case".
A file that says nothing new should not exist.
