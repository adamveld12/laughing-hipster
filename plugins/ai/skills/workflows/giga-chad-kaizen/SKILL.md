---
name: giga-chad-kaizen
description: |
    Retrospective, stats or efficiency report covering past omp sessions in a time window (hackathon, sprint) or one project session: token, cost, subagent, parallelism and code-share stats, PR and CI stats, where the user had to steer, agent mistakes, and change proposals ranked by impact and effort. Posts the ranked list to the chat and asks where the full report should go (Notion, local Markdown file, or other). Use when asked for a retro, retrospective, kaizen, or "how could we have been more efficient".
---

# Giga-chad kaizen: archive → stats → ranked list in chat → full report

## 1. Scope first (Question tool)
- Fix the window in local time AND in UTC (e.g. Mon 00:00 CT → Fri 12:00 CT = 06:00Z → 18:00Z).
- Confirm which sessions and projects count, and whose PRs get full stats and whose a summary.
- In the same question form, ask where the full report should go. Offer exactly these options and let the user add their own: **Notion** (default: the "Areas" database, see section 5), **local Markdown file** (ask for or propose a path), **Other** (the form's free-text answer). Also confirm the title and tags. NEVER pick a destination without asking.
- AGENTS.md and ruleset changes are proposals only unless the user consents.
- Single-project retro: `archive.search("<project>", project="*")` finds the sessions; a long project may be ONE session with many subagents.
- Work done outside omp (Devin, Claude web, humans) is not in the archive. Get stats for it from the PRs (`gh`) and from Linear ticket comments and activity, and keep it out of the token tables.
- Notion "Areas" `Tags` is a fixed option list (CI/CD, Reliability, Observability, Security Ops, Platform Usability (DevEx), FinOps, Team Process). Offer those as the tag choices; free-text tags get rejected.

## 2. Enumerate sessions (eval `archive`; read help://eval/archive first)
- All methods are async. Pass `subagents: true` to include subagent transcripts.
- Forks repeat the parent's history. Before counting, dedupe calls by callId and user messages by (time, text); raw counts run about 25% high.
- Classify each session in or out of scope from its first turns. Out-of-scope sessions count only in totals.
- Harness-injected messages (the "Continue task now…" nudges, advisories, todo-continuation prompts, watcher notifications) are NOT indexed. When you need counts, read them from the session JSONL with `jq`.
- Background jobs often lack end times. Label time as a lower bound.
- `archive.calls(...)` caps at 10000 across the window and drops subagents from before the cap. For one session, loop `archive.messages(file, kinds=["call"], limit=10000)` over the main file and each subagent file instead.
- `archive.session(id, limit=500)["prompts"]` lists only prompts typed in the editor. The session's opening prompt (and any pasted or SDK prompt) can be missing, so read turn 1 with `archive.transcript(file, turns=[0,1])`. For steering quotes, read every prompt. For the turn around a sharp prompt, use `archive.transcript(file, since=…, until=…, detail={"user":"full","assistant":"normal","call":"brief","result":"omit"})`.
- Advisor reminders (`<advisory>` blocks in user turns) are steering too. Count them and quote them next to the user's prompts.

## 2b. Token, cost, subagent and parallelism stats (works; verified)
The archive API has no token fields, but the session JSONL does. Subagent transcripts live in a sibling directory named after the session file without `.jsonl` (`<session>/<AgentName>.jsonl`, plus `__advisor.jsonl`; ignore `changes.jsonl`).
- **Agent turns:** records with `type == "message"` and `message.role == "assistant"` carry `message.usage = {input, output, cacheRead, cacheWrite, totalTokens, reasoningTokens, cost: {total}}` and `message.model`.
- **Housekeeping calls:** records with `type == "model_usage"` carry top-level `usage`, `model`, `purpose` (title, recap, memory, job-widget, task-label, composer-prediction, task-completion-probe).
- Sum both kinds; report main / subagents / advisor / housekeeping separately, by model, and per subagent. Expect cache reads to be about 95% of total tokens: always give output tokens and cost alongside the total.
- **Subagent count and batch size:** `task` calls' `args.tasks` length.
- **Parallelism:** per subagent file, interval = first to last assistant timestamp; sweep the intervals for time-weighted mean concurrency, max, and the share of time with only one running. Also tool calls per assistant message (count `toolCall` blocks in `message.content`), main vs subagents.
- **Tokens that went to code:** added lines from `gh pr diff <n> -R <repo>` for the PRs the session opened, characters ÷ 3.5–4, as a share of output tokens; say it is an estimate. `write`/`edit` args undercount because subagents write files through bash heredocs. Exclude project PRs made outside the session and say so.
- **Failed calls:** `archive.messages(file, kinds=["result"])`, count `isError`. MCP CLI wrappers (`mcp-linear`, `mcp-notion`) often return validation errors ("Invalid arguments", "missing required argument", "must match pattern") with `isError` false. Grep result text for those and report them separately as "wasted calls"; the `isError` count alone undercounts.
- **Silent no-op writes:** look for an update call whose result printed nothing, followed later by the same update. That pattern is a write that did not apply.
- State the cut-off: the analysis itself is not counted.

## 2c. Statistics section to publish (the user likes this set; include all of it)
Six small tables, each followed by 2–3 bullets that say what the numbers mean:
1. **Tokens and cost:** rows main agent, N subagents, advisor, housekeeping, total; columns model requests, total tokens, output tokens, cost. Bullets: cache-read share; by-model split; main-agent cost vs all-subagent cost and their output ratio.
2. **Subagents and parallel work:** subagents spawned and spawn calls; agents per spawn call (mean, max); minutes with ≥1 subagent running; mean concurrency; share of that time with only one running; total subagent minutes; tool calls per message for main and for subagents (with share of messages making >1 call). Bullets: which subagents used the most tokens and what they were for (research vs PR-producing split, with cost).
3. **Tool calls:** total with main/subagent/advisor split; failed count and rate; top tools; file edits and writes; questions asked through the question tool; waits.
4. **Code:** PRs opened by the session (merged, closed); lines added and removed; estimated tokens in merged added lines; share of output tokens that became merged code; text written into files, PR bodies and tickets; cost per merged added line; total tokens per merged added line.
5. **Pull requests and CI:** created→merged (median, max); ready→approval median; approval→merge median; CI runs and failures; force-pushes; PRs with a commit after a CI failure or review comment; human vs bot review comments. Also report:
   - Approvals given before the PR's final destructive content changed: compare `reviews[].submittedAt` with `head_ref_force_pushed` events from `gh api repos/<o>/<r>/issues/<n>/timeline`.
   - Stated merge orders that were broken: compare the `mergedAt` of dependent PRs with the order their bodies give.
6. **Interaction:** user prompts and active days; busiest days; output tokens per prompt; cost per prompt.

Before publishing, recompute every derived figure quoted in a bullet (ratios, "the N agents that…" sums) from the per-agent table. One such sum was wrong on first publish.

## 3. Fan out research (effort medium; `scout` for read-only work)
One agent per session group writes `local://retro-sessions-aN.md` using this fixed outline:
0 size and models · 1 timeline of tickets and PRs · 2 dev loop and repeats · 3 repeated issues (frequency, cost, evidence, root cause) · 4 user steering quotes and what would have avoided each · 5 agent mistakes and the preventive rule or tool · 6 waiting (durations) · 7 candidate rules, tagged root, workspace, repo or RULES.md · 8 review: caught before merge vs after merge or deploy.

Parallel agents:
- **Tool stats:** calls by tool and model, error rates, bash and eval durations by category (tests, lint, Tilt, CI watching), wait and ask time, requested vs effective subagent effort.
- **GitHub (read-only `gh`):** PRs created or merged in the window, review timings (ready → approval, approval → merge), empty vs substantive reviews, CI jobs and attempts, and failure reasons from logs. `actions/runs` returns only the latest attempt; use the job's `run_attempt`. Write a CSV. A Sonnet subagent does a 16-PR list in about 2 minutes.
- **Context:** the Linear project and tickets, Notion plan pages, and Slack via Glean. Glean returns summaries, so mark those quotes [Glean-reported].

For a single session, skip the fan-out: compute sections 2b and 2c in one eval kernel and spawn only the GitHub agent.

## 4. Synthesis agents (each reads all the notes)
- **Stats:** recompute percentiles from the CSV. Exclude vendored blobs, generated files and lockfiles from LOC. A commit trailer gives only a floor for "agent-written".
- **AGENTS.md:**
  - Audit the existing rules: followed, broken, wrong or impossible.
  - Rank diffs with evidence and token deltas, and mark the 80/20 picks.
  - Add an "enforcement beats prose" table (CI, rulesets, omp config, spawn templates), and list which procedures move into skills.
  - Bucket every proposal by the file that should hold it:
    - user-level generic work style (dotfiles);
    - workspace, org-specific (e.g. `~/code/AGENTS.md`);
    - repo;
    - `RULES.md` for anything subagents must follow.
  - omp task subagents load no file named `AGENTS.md`. They get only `RULES.md` sticky rules, `CLAUDE.md` files and `@`-imported text, so a rule that subagents broke can't be fixed in AGENTS.md.
  - Give net tokens per file. Count `RULES.md` per request, since it rides on every main and subagent request.
- **Ranked change recommendations (REQUIRED):** one table, sorted from highest impact and lowest effort down to lowest impact and highest effort. Columns: rank, change, impact (high/medium/low), effort (low/medium/high), evidence, where it would live. Evidence must be a number or incident from the stats or transcript (tokens, dollars, hours of delay, a user quote), never a general principle.
- **Review guidance:** what caught bugs, the cheapest catch for each defect, a checklist, and the human vs agent split with time budgets.
- Re-verify every claim about live settings (rulesets, merge methods, required checks) and every claim about harness behavior (omp:// docs) before publishing.

## 4b. Applying recommendations the user picks
- Sticky rules for every agent, subagents included, go in `~/.omp/agent/RULES.md`, which is in the dotfiles at `~/.files/plugins/ai/RULES.md`. Keep it short, because it is sent with every request.
- Main-agent working style goes in `~/.omp/agent/AGENTS.md`. That file is a symlink to `~/.files/plugins/ai/AGENTS.md` (dotfiles repo; commit there).
- Babylist workspace rules go in `~/code/AGENTS.md`. It is not tracked in git, so say that it can't be committed.
- When a new rule covers an existing line, remove the old line rather than keeping both.

## 5. Compose and publish
- **Chat first:** ALWAYS post the ranked recommendation table in the chat reply, whatever the destination, with the headline statistics above it. The user reads the ranking in chat and the detail in the report.
- **Full report layout:** summary, what shipped, statistics (2c), what worked, where the user had to steer, agent mistakes, process gaps, ranked recommendations, open items. Include a mermaid flowchart of the loop. ALWAYS include a mermaid gantt chart of the timeline, in every retro (single-session too): milestones or features as sections, with dated bars, including canceled or restarted work. The user asked for it every time. Mark inferences with `[INFERENCE]` and put long diffs in `<toggle heading="h3">` (Notion) or `<details>` (Markdown).
- **Local Markdown file:** write the same layout with the `write` tool to the path the user chose, and give the full path in the reply.
- **Notion:** call `mcp__notion_create_pages` with a `data_source_id` parent (pass a JSON file: `{parent:{type:"data_source_id",data_source_id}, pages:[{properties, content}]}`). Multi-select values are a JSON-array string. Wrap `*.md` filenames in inline code, or Notion auto-links them. Give every code fence a language (`plain text`, `markdown`, `diff`, `mermaid`).
- Notion default for the user's personal retros: the "Areas" database (PARA), data source `collection://3d66928b-f6f1-801f-b729-000b402ce477`, properties `Name` and `Tags`.
- **Adding sections later:** `mcp__notion_update_page` with `command: update_content` and `content_updates: [{old_str, new_str}]`. Fetch first: stored text uses `<b>…</b>` for bold and escapes `$` as `\$`, so copy `old_str` from the fetch output.
- **Verify** by fetching the page: count the mermaid, diff and toggle blocks, and check for `](http://` autolinks. omp truncates MCP stdout even when redirected, so write the fetch to a file (`mcp-notion fetch … > f.json`) and parse `.text` with `jq`/Python.
  - Markdown tables come back as pipe tables (`| --- |`), not `<table>`. Count those instead.
  - Notion autolinks bare `AGENTS.md` and `RULES.md` even inside table cells. Fix all of them in one `update_page` with `command: update_content`, `content_updates: [{old_str: "[AGENTS.md](http://AGENTS.md)", new_str: "`AGENTS.md`", replace_all_matches: true}]`.
- omp's bash policy blocks `sed -i`, `grep`, `head`, `cat` and `find` inside bash calls. Use the `edit`, `grep`, `read` and `glob` tools, or `jq`/Python for JSON.
