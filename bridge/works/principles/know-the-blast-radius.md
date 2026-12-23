---
name: know-the-blast-radius
when: before changing shared code
check: The evidence lists who calls or depends on what is changed, and whether each was checked.
---
Before you change something, find everything that depends on it: callers, importers, screens, saved data, other projects.
Use the code graph when the project has one, otherwise search.
A changed signature, prop or stored shape with a caller you did not update is a new bug.
