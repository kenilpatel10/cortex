---
name: test-behavior-not-implementation
when: writing or changing a test
check: The test fails when the behaviour is broken and still passes when only the inside is rearranged.
---
Assert what a user or caller can observe: returned values, errors, visible state, effects on other systems.
Two checks for every test: break the behaviour and it must fail; change only the inside and it must not.
No loose assertions, and no expected value worked out by the code under test.
