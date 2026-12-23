---
name: guard-the-context-window
when: there is a lot to read, or output is large
check: Bulk reading went to a helper and only its conclusion came back.
---
Hand bulk reading and wide searches to a helper, and keep only the conclusion in the main thread.
A helper is the same worker with the same principles, not a role. Give it file paths, not pasted text.
You own what a helper returns: read its diff or check its claim before relying on it.
