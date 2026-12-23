---
name: make-operations-idempotent
when: a step changes saved state, or runs in a loop or on a retry
check: Running it twice, or after a crash half way, ends in the same correct state.
---
Each run works out what to do from the current state, not from what it believes happened before.
Leftover locks and temporary files must be recognisable as stale.
Write to a temporary path and rename into place.
