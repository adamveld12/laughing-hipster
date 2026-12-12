---
name: adams-pr-review
description: Adam's PR review. Reviews a GitHub PR (his own or someone else's) for naming, excess code, defensive-coding bloat, security, and Kubernetes/platform-availability risks; ranks findings by severity, then posts the ones Adam picks as his review comments. Use when Adam asks to review a PR, says "review this PR", "adam's review", or gives a PR URL/number for review.
---

# Adam's PR review

**Done when:** findings are shown in chat, and the ones Adam chose (or all, in auto mode) are posted to the PR as his review.

## Inputs

- PR: URL, `owner/repo#N`, or `N` (current repo).
- Mode: **pick** (default) or **auto**. Auto only when Adam says so ("auto", "just post it").
- Extra focus: anything else Adam names in the prompt gets its own list in the report.

## 1. Gather (read-only)

```bash
gh pr view <N> -R <owner/repo> --json title,body,author,baseRefName,headRefName,files,url
gh pr diff <N> -R <owner/repo>
gh api user --jq .login   # Adam's login: decides own PR vs someone else's
```

Read surrounding code on the base branch for context. Never check out the branch in Adam's main checkout; use `git-worktree` if a local tree is needed.

## 2. Review

Run three review passes in parallel subagents. Give each one the PR URL, the diff, and its checklist below. Each returns findings as `path:line | severity | what is wrong | why it matters | fix`, with diff evidence only.

**Pass A: code quality**

- **Naming:** unclear, inconsistent with the codebase, or misleading names.
- **Too much code:** speculative abstractions, duplicated helpers where an existing function fits, dead code, scope beyond the PR's purpose.
- **Defensive coding:** redundant validation, catch-alls, retries or fallbacks for states that cannot occur. Flag missing basics that would crash.
- **Linear link:** the PR title, body or branch references a Linear ticket (e.g. `ENG-123`) and the ticket matches the change. Missing or mismatched link is a Low finding.

**Pass B: security**

- **Security:** unsanitized input (SQL, shell, path, template, SSRF), secrets in code or logs, missing authz checks, roles broader than least privilege, wildcard IAM/RBAC, a shared or default service account instead of one per service.

**Pass C: Kubernetes / platform availability**

- **Kubernetes / platform availability:** missing resource requests/limits, missing or wrong liveness/readiness probes, no PodDisruptionBudget, single replica for a serving workload, `latest` image tags, missing anti-affinity, privileged or root containers, no `securityContext`, unsafe rollout strategy, migrations or config changes that break a rolling deploy.

The main agent merges the three lists, removes duplicates (keep the higher severity), and drops findings without evidence in the diff. No style nits that a linter would catch.

## 3. Report in chat

Number every finding so Adam can pick by number. Group by severity: **Critical, High, Medium, Low, Nit**. State "none" for empty levels.

```
### High
3. path/to/file.go:42: <what is wrong>. <why it matters>. Fix: <suggestion>.
```

Then:

- **Security** list: the security findings, by number.
- **Kubernetes / availability** list: the platform findings, by number.
- One list per extra focus Adam asked for.
- One-line verdict: approve, approve after fixes, or request changes.

## 4. Post

- **Pick mode:** ask Adam which numbers to post and the review action (comment, request changes, approve) with the Question tool. Recommend request changes when any Critical/High finding is picked.
- **Auto mode:** post all findings except Nits; request changes if any Critical/High, else comment.
- **Adam's own PR:** don't post a review. Ask which numbers to fix with the Question tool, fix them on the PR branch (in a worktree via `git-worktree`), commit each fix as a Conventional Commit, push, then run `pr-watch`. Report the commits and anything left unfixed.

Post as one review so Adam's reviewers get a single notification. Never mention AI, agents or tooling in posted comments.

### Adam's voice

- Short. Ask a probing question instead of giving an order: "Why not …?", "Is it worth adding …?", "Could this reuse …?"
- Put the evidence and the fix in inline code: names, file:line, a corrected snippet.
- Critical or High findings are stated directly with the fix: "X does not exist. Use `Y`."
- No `nit:` or `blocking:` prefixes. Show severity through wording, plus "nit" in the prose when it fits.
- Plain sentences, casual tone, almost no exclamation marks. Emoji only in approvals.
- Approval bodies are one line: `LGTM 🚢`, `🚀`, or "One nit/suggestion but otherwise 🚢".
- If the review has only minor findings, close with "Otherwise looks good 👍".

Examples from his past reviews:

```
Why not always run `--ignore-not-found=true`?
is it worth adding one for address? `arn:aws:dataprotection::aws:data-identifier/Address`
`getAnnouncementQueryKey()` does not exist. Use `getRegistryBirthAnnouncementsQueryKey(registryId)`.
Could this compute `maximum(:id) + 1` after the example creates its records? Before, the first fixture can take that id.
```

### Posting command

```bash
gh api repos/<owner>/<repo>/pulls/<N>/reviews -X POST --input - <<'EOF'
{"event": "REQUEST_CHANGES", "body": "<summary>",
 "comments": [{"path": "path/to/file.go", "line": 42, "side": "RIGHT", "body": "<finding + fix>"}]}
EOF
```

`event` is `COMMENT`, `REQUEST_CHANGES`, or `APPROVE`. Lines must be in the diff; put findings on lines outside the diff in the review body. Report the review URL when done.
