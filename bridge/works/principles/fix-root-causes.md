---
name: fix-root-causes
when: a fault is being fixed
check: The evidence names the first place the system went wrong, and the change is made there.
---
Follow the symptom back to the first place something went wrong, and fix it there.
A guard, a retry, a swallowed error or a clamp is a fix only when the state it handles is a legitimate one.
Look for the same mistake elsewhere and fix every instance, or list the ones you left and why.
Say what always-on signal (a check, a log line, a test) would have made this cause obvious.
