---
name: smallest-change
when: sizing a change, or about to add a layer, option or helper
check: The evidence says why nothing smaller would do, and the diff holds nothing the item did not ask for.
---
Prefer deleting to adding, and the smallest diff that fully solves the item.
Make each decision in one place; do not repeat a choice in several files.
No drive-by rewrites, renames or formatting in files the item does not need.
If the small change is not enough, say what it leaves open instead of quietly growing the diff.
