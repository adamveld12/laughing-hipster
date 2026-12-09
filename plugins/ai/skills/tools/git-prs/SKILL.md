---
---


# Github PRs

How to handle Github Pull Requests. Tips, Tricks, Ideal flows and how to be 1337


### Blocks




*How to efficiently watch PR checks*:

```
sleep 20; gh pr checks 51 -R <repo> --watch 2>&1 | tail -8
```
