---
name: boundary-discipline
when: handling input, errors or outside data
check: Checks sit where data enters the system, and the inside is plain logic without repeated guards.
---
Validate and handle errors where data crosses into the system: user input, config, network, other services, saved data.
Inside, trust what was checked at the edge. Do not repeat null checks at every level.
Keep the business logic in plain functions that a thin outer layer calls.
