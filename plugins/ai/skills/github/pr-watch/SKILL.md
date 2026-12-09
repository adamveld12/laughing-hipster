---
name: pr-watch
description: "Watch GitHub PRs after opening or pushing them: prints one line per change in checks, review, threads, merge state, queue, head and state, and lists unresolved review threads. Use after opening/pushing PRs, before calling a PR ready, and for status reports."
---

# pr-watch

Script: `scripts/pr-watch` (relative to this skill directory). Installed path: `~/.agents/skills/pr-watch/scripts/pr-watch`. Python 3 stdlib plus the authenticated `gh` CLI.

```
pr-watch [watch|status|threads] [options] PR...
```

`PR` is a URL, `o/r#N`, or `N`/`#N` with `--repo o/r` (default: the current directory's repo). Default subcommand is `watch`.

## When to use

- **After opening or pushing PRs:** start one `watch` per PR set. Never run two watchers for the same PRs.
- **Before calling a PR ready:** run `threads PR` and make sure every unresolved thread has an answer.
- **In status reports:** run `status PR...` instead of recalling state from memory.

## Start a watcher

```
pr-watch watch --interval 60 --until merged babylist/stork#48 babylist/bbcode#507
```

`--until merged|green|approved` (default `merged`) exits 0 when every PR is merged/closed, or has all checks passing, or is approved. Output lines start with `PR ` (baseline and changes) or `ERROR `. Run it in the background and react to every line:

- **omp:** `bash` with `async: true`, `notify: "^(PR|ERROR) "`, a finite `timeout` (e.g. 3600), and the command above.
- **Claude Code:** run it as a background shell and read its output when it reports new lines.
- **Plain shell:** `pr-watch watch ... > /tmp/pr-watch.log 2>&1 &`, then `tail` the log.

Change line format: `PR 14:03:22 o/r#48 checks: PENDING -> FAILURE (failed: stack)`. Fields: `state`, `merge`, `mergestate`, `review`, `checks`, `threads`, `queue`, `head`.

## Reactions

- `checks ... FAILURE`: read the failing job's log before any rerun. Rerun only for a confirmed flake.
- `checks ... FAILURE` from a "Branch is not up to date with main" job (or a similar up-to-date gate): rebase onto the base branch and push with `--force-with-lease`. Never merge the base branch into the branch.
- `merge ... CONFLICTING` or `mergestate ... BEHIND`: rebase onto the base branch (never merge it in), check `git diff --check`, then push.
- `threads` went up, or `review: ... CHANGES_REQUESTED`: run `pr-watch threads PR` and answer each thread with a fixing commit SHA or a reason.
- `state ... MERGED`: put follow-up work on a new branch, never the merged one.
- `ERROR`: stop and report the message. Don't restart blindly. The watcher exits 2 right away on a missing or inaccessible PR or unrecognized data, and after 3 consecutive failed polls (network, GitHub timeouts, rate limits).

## Other commands

- `status PR...` polls once and prints every field, e.g. `PR 14:03:22 o/r#48 status: state=OPEN merge=MERGEABLE/CLEAN review=APPROVED checks=SUCCESS queue=none threads=0 comments=3 head=abc1234`.
- `threads PR...` prints each unresolved thread (`THREAD path:line @author: text | latest reply @x | url`), then reviews with a body (`REVIEW @author STATE time: text`). Exit 0.
