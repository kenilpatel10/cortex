---
name: model-the-domain
when: writing logic with states, or adding another branch
check: The change does not add a flag or else-if that must be kept in step with another one.
---
Put the rules of the domain into structure: a table, a state list, a typed model, a reducer.
Another boolean that must stay in step with the others is a sign the model is missing.
Do not add indirection that removes no branches.
