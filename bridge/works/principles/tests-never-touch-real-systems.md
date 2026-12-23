---
name: tests-never-touch-real-systems
when: running or writing any test or reproduction
check: The evidence says which server and account every check used, and none was a real or shared one.
---
A test or a reproduction runs against something pretend or local: never a shared server, a real account or real data.
Before running, find out which address and sign-in the check would use. If it is a real one, put a pretend one in first.
If the only way to see the fault is on a shared system, stop and ask.
