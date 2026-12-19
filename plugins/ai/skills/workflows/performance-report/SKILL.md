---
name: workflow-performance-report
description: "Build or update a personal output report from GitHub, Linear, Slack, meeting notes and the calendar: PRs opened, merged and reviewed, tickets resolved, people worked with, plus qualitative highlights and kudos. Facts are stored as JSONL (loadable into SQLite), rolled up per week, and shown in an index.html with 3D charts and a week picker. Use when asked for a performance report, weekly output report, brag doc, 'how much did I ship this week', or to add a week to an existing report."
---

# Performance report

A report is a folder that grows by one window of data each time this skill runs:

```
<report>/
  data/*.jsonl     facts, one row each, replaced by id (source of truth)
  data/meta.json   person, login, bots, name aliases, collected windows
  data.js          per-week rollups, generated; the only data the page loads
  index.html       the page markup, a copy of assets/template.html; holds no data
  report.css       the page's styles, a copy of assets/report.css
  report.js        the page's code, a copy of assets/report.js
  perf.db          optional SQLite copy of the facts
```

```mermaid
flowchart LR
  collect[Collect a window] --> raw[raw files in /tmp]
  raw --> ingest[scripts/ingest.mjs]
  ingest --> facts[data/*.jsonl]
  facts --> build[scripts/build.mjs]
  build --> rollup[data.js]
  rollup --> page[index.html]
  facts --> sqlite[scripts/to-sqlite.mjs]
```

Scripts are in this skill's `scripts/` directory and need only Node 22 or later.

## 0. Find the report, or ask

1. Look for a report in the current directory: `./data/meta.json`, then `./perf-report/data/meta.json`.
2. **A report exists:** add to it without asking where. Use the time frame the user gave. With no time frame, use the current week: this Monday through today.
3. **No report exists:** ask two questions with the question tool, in one form:
   - Where should the report live? Preselect `./perf-report` in the current directory and let the user type another path.
   - What time frame? Preselect the current week (this Monday through today) and offer last week and the last four weeks.
   On the first run, also get the person's full name, GitHub login (`gh api user --jq .login`) and Slack display name (check it in the Slack results; it can differ from the GitHub name).

Windows may overlap earlier ones. Every fact has an id, so collecting the same day twice replaces rows instead of duplicating them.

## 1. Collect

Write the raw files below into one directory, for example `/tmp/perf-raw`. `$S` and `$U` are the window's start and end dates (`YYYY-MM-DD`), `$L` is the GitHub login. Run the sources in parallel. A source that fails is skipped: leave its file out and say so in the final report.

### GitHub → `prs.json`, `reviewed.json`

```bash
gh api graphql --paginate -f q="author:$L is:pr updated:>=$S" -f query='query($q:String!,$endCursor:String){search(query:$q,type:ISSUE,first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number title url state additions deletions changedFiles repository{name} createdAt mergedAt reviews(first:40){nodes{author{login __typename ... on User{name}} submittedAt state}}}}}}' | jq -s '[.[].data.search.nodes[]]' > prs.json

gh api graphql --paginate -f q="reviewed-by:$L -author:$L is:pr updated:>=$S" -f l=$L -f query='query($q:String!,$l:String!,$endCursor:String){search(query:$q,type:ISSUE,first:100,after:$endCursor){pageInfo{hasNextPage endCursor} nodes{... on PullRequest{number title url repository{name} author{login __typename ... on User{name}} reviews(author:$l,first:20){nodes{submittedAt state}}}}}}' | jq -s '[.[].data.search.nodes[]]' > reviewed.json
```

### Linear → `tickets_done.json`, `tickets_created.json`

```bash
F='["id","title","team","project","createdAt","completedAt","createdBy","assignee","url"]'
mcp__linear_list_issues -j "{\"assignee\":\"me\",\"completedAt\":\"$S\",\"limit\":250,\"fields\":$F}" > tickets_done.json
mcp__linear_list_issues -j "{\"creator\":\"me\",\"createdAt\":\"$S\",\"limit\":250,\"fields\":$F}" > tickets_created.json
```

Follow `cursor` when `hasNextPage` is true and merge the pages' `issues` arrays.

### Slack, through Glean → `slack_docs.ndjson`

A `from:` operator in the query text is ignored. Use facet filters, and follow `cursor` while `hasMoreResults` is true:

```bash
glean search --json '{"query":"","pageSize":100,"requestOptions":{"datasourcesFilter":["slack"],"facetFilters":[
  {"fieldName":"from","values":[{"value":"<Full Name>","relationType":"EQUALS"}]},
  {"fieldName":"last_updated_at","values":[{"value":"past_week","relationType":"EQUALS"}]}]}}'
```

Each result is a thread or DM the person posted in. Fetch the contents in batches of 15 URLs and write one line per thread:

```bash
glean documents get --json '{"documentSpecs":[{"url":"…"},…],"includeFields":["DOCUMENT_CONTENT"]}' \
  | jq -c '.documents | to_entries[] | {url:.key, container:.value.metadata.container, text:(.value.content.fullTextList // [])}' >> slack_docs.ndjson
```

Message lines look like `Name (YYYY-MM-DD HH:MM): text`, with replies prefixed `> `. `ingest.mjs` parses them and keeps only dates inside the window. For windows older than a week, use `past_month` in the facet. Glean's index may be incomplete; say so in the report.

### Calendar → `calendar.json`

```bash
mcp__notion_calendar_list_events "${S}T00:00:00-08:00" "${U}T23:59:59-08:00" "America/Los_Angeles" > calendar.json
```

`ingest.mjs` keeps events with `isMeeting`, at least two attendees, not declined and a timed period, which drops focus blocks, breaks and all-day markers.

### Ingest and build

```bash
S=~/.agents/skills/performance-report/scripts
node $S/ingest.mjs --dir <report> --raw /tmp/perf-raw --since $S --until $U   # first run: add --person, --login, --slack-name
node $S/build.mjs --dir <report>
```

`ingest.mjs` prints the row counts per file. After the first ingest, look at the people in `data/slack.jsonl` and `data/reviews.jsonl` and edit `data/meta.json`:

- `aliases`: map every other spelling of a person to their Slack name (`"Sam Rivera": "Samantha Rivera"`). The same person shows up under a GitHub name, a Slack name and a calendar name (taken from the invite, or built from a `first.last@` address, so `Dana Mcbride` for "Dana McBride", or `Bill Chen` for "William Chen"). The people chart ranks by how many of these sources a person appears in, so unmerged names understate the signal. When two names might be the same person but you cannot tell, leave them separate and say so.
- `bots`: add any bot names or logins that show up as people.
- `orgs`: empty by default, which keeps PRs and reviews from every GitHub owner the search returns, personal repos included. The skill does not choose a scope. If the user asks to limit the report, pass `--org <owner>` (repeatable) to `ingest.mjs` with the raw files for the whole covered range: it records the owners in this report's `meta.json`, removes stored PRs and reviews from other owners, and applies the same filter on later runs. To widen it again, edit `orgs` in `meta.json` and re-ingest.

Then run `build.mjs` again.

### Long windows (more than two weeks)

A 90-day backfill was run this way. The same raw file names apply; only the collection is chunked.

- **GitHub:** one query over the whole window fails with HTTP 502 and search stops at 1,000 results. Split the authored-PR query by `created:A..B` ranges of about 200 PRs each (check sizes with `issueCount`), use `first:40` and `reviews(first:30)`, add one query for `merged:>=$S created:<$S`, retry on failure, and merge with `jq -s 'unique_by(.url)'`.
- **Slack:** search one week at a time with a date range in the facet, `{"fieldName":"last_updated_at","values":[{"relationType":"GT","value":"<day before>"},{"relationType":"LT","value":"<day after>"}]}`, then de-duplicate the URLs before fetching contents.
- **Calendar:** call once per 30 days and merge the events into one `calendar.json` with the shape `{"accounts":[{"calendars":[{"events":[…]}]}]}`.
- **Linear:** one call, following `cursor`.
- **Qualitative callouts:** split the window into chunks of about three weeks and give each to a subagent, at medium effort, in one batch. Give each a text file of the Slack messages in its range (thread root plus in-range lines) and the rules from section 2, and have it write the three JSONL files. Review the kudos before ingesting and drop any that are not praise.
- `build.mjs` drops empty weeks at either end of the collected range.

## 2. Qualitative callouts

The counts miss presentations, plans, help given to other teams and praise. Find these in three places, write them as JSONL rows, and add them with `ingest.mjs --add`.

**Slack.** Scan other people's messages in `slack_docs.ndjson` for praise and for references to things the person did:

```bash
grep -iE "thank|kudos|shout|great|awesome|amazing|love|appreciate|well done|props|presentation|preso|demo|talk|slides"
```

- Read the thread root before using a hit. Praise in a thread the person posted in is often aimed at someone else. Keep a quote only when the thread shows it was aimed at the person or at a team they were on.
- Messages that reference an event ("you mentioned in your presentation on Tuesday") are evidence for a highlight even when they are not praise.

**Meeting notes and transcripts.** Gemini notes live in Google Drive and are searchable through Glean:

```bash
glean search --json '{"query":"Notes by Gemini","pageSize":60,"requestOptions":{"datasourcesFilter":["gdrive"],
  "facetFilters":[{"fieldName":"last_updated_at","values":[{"value":"past_week","relationType":"EQUALS"}]}]}}'
```

- Keep notes whose meeting date is in the window and whose attendee list includes the person. The search also returns unrelated documents.
- The summary sits before the line "Want to see more?". Take the bullets that name the person, and the "Next steps" items shaped `[Person Name] Do something: details`, which are their commitments.
- AI summaries can be wrong, and they turn anecdotes into claims. Use a summary bullet only when Slack, Linear, GitHub or the calendar supports it, or give the item the source `AI notes`. Leave out anything surprising that nothing else supports.
- Notion meeting notes (`mcp__notion_query_meeting_notes`) are a second source when that tool is available.

**Calendar.** Look in `calendar.json` for events that explain a highlight: a large meeting where the person presented, an on-call shift, a retro they ran, meetings with other teams.

**Rows.** Every row needs a stable `id` (start it with the date) and a `date` inside the window.

```jsonl
{"id":"2026-03-11-architecture-presentation","date":"2026-03-11","title":"Presented the access model to the engineering leads","body":"One or two sentences: what the person did and what came of it.","sources":["Calendar","AI notes","Slack"]}
{"id":"2026-03-10-rivera-launch","date":"2026-03-10","who":"Samantha Rivera","where":"#announcements","dm":false,"about":"Staging reservations launch","text":"Exact quote"}
{"id":"2026-03-11-governance-one-pager","date":"2026-03-11","meeting":"Team sync","text":"Write a one-pager on the permissions redesign"}
```

- **Highlights** (`highlights.jsonl`): four to seven per week. `sources` uses `Slack`, `Calendar`, `Linear`, `GitHub`, `AI notes`.
- **Kudos** (`kudos.jsonl`): up to ten per week, quoted exactly. For a direct message set `"dm": true` and `"where": "DM"`, and fill `about`. `ingest.mjs` drops the text of DM rows, so only the person, date and topic are stored.
- **Commitments** (`commitments.jsonl`): the person's next steps from meeting notes.

```bash
node $S/ingest.mjs --dir <report> --add highlights=h.jsonl --add kudos=k.jsonl --add commitments=c.jsonl
node $S/build.mjs --dir <report>
```

## 3. The page

Copy `assets/template.html` to `<report>/index.html`, and `assets/report.css` and `assets/report.js` beside it, when the report is new or when the assets are newer than the copies. The page holds no data and needs no edits per week. It opens from `file://` by double-click, because `data.js` is loaded with a script tag (browsers block `fetch` of local files).

### Content Security Policy

The page runs under `default-src 'self'` with no `'unsafe-inline'`, so it can be deployed behind a strict policy. Keep it that way:

- **No inline styles or scripts.** No `<style>` block, no inline `<script>`, and no `style="…"` attribute, in `template.html` or in any HTML string that `report.js` assigns to `innerHTML`.
- **Fixed variants are classes** in `report.css` (`glow-1`…`glow-4`, `tone-0`…`tone-4`, `fill-1`…`fill-3`).
- **Computed values are set through the DOM** after the elements exist: `el.style.width = …` or `el.style.setProperty("--chip", …)`. The policy allows these; it blocks only style attributes in markup.
- **Deployment needs** `script-src 'self'` for `report.js` and `data.js`, and `style-src 'self'` for `report.css`. Nothing is loaded from another origin.

### Architecture and performance rules

These keep the week picker instant with a year or more of data. Keep them when changing the page.

- **The page never sees raw facts.** `build.mjs` does all bucketing. `data.js` holds one object per ISO week (Monday start): scalar counts, per-day columns, per-repo and per-project counts, per-person interaction totals, sorted merge and review durations, and that week's highlights, kudos and commitments. A year is about 270 KB.
- **Additive numbers use prefix sums** built once at load, so any range of weeks costs two array lookups per number.
- **Everything else merges per-week pieces**: means from concatenated durations, distinct people and invitees from per-week maps. Each range's aggregate is computed once and cached.
- **One DOM update per animation frame.** Picker events only set the range and schedule a render; several moves in one frame collapse into one render.
- **Canvases redraw every frame and read the current aggregate.** Camera terms are computed once per frame, each box draws only its three visible faces, people nodes are pre-rendered sprites, the people chart shows at most 80 nodes, and box outlines are skipped above 24 columns.
- **Measured on 52 synthetic weeks:** a new range renders in about 1 ms and a frame draws in about 11 ms. Re-measure after changing the drawing code.

### House style

- **No external requests.** No CDN scripts, fonts or images. The 3D is hand-written on a 2D canvas (yaw and pitch rotation, perspective projection, far-to-near painting), not a library.
- **Dark theme.** Background `#070912` with two soft radial glows (cyan top left, violet top right). Cards are translucent panels with a 1px border and 16px corners.
- **Palette.** Cyan `#6ee7ff`, violet `#a78bfa`, green `#34d399`, amber `#fbbf24`, rose `#fb7185`. One color per series, used the same way everywhere.
- **Layout, top to bottom.** Title with a cyan-to-violet gradient on the name, the week picker, four KPI cards, two 3D charts side by side, three lists with horizontal bars, the "Beyond the numbers" section, then footnotes.
- **Week picker.** A strip with one column per week; column height is that week's merged PRs plus resolved tickets. Click a week to select it, drag across weeks to aggregate them, or use the arrow keys (Shift extends). "Latest week" and "All weeks" chips sit above it. The page opens on the latest week.
- **KPI cards.** A large number, a label, and one line of detail. The card tilts toward the pointer.
- **Chart 1, output over time.** 3D bars on a time × series grid: one column per day for one or two weeks, one per week beyond that. It rotates slowly, can be dragged, and shows a tooltip on hover. Bars ease to their new heights when the range changes. The series with the largest values sits in the back row.
- **Idle rotation.** Dragging a chart stops its rotation. After 15 seconds without a drag or hover on that chart, it starts rotating again. Both charts behave this way.
- **Chart 2, people, ranked by signal.** The signal is how many ways the person worked with someone in the selected weeks, out of three: multi-turn Slack conversations, GitHub reviews in either direction, and small meetings. All three is the strongest signal. Nodes sit on rings around a glowing center node: all three closest, then two, then one, with people who only exchanged stray Slack messages outermost. Ring color and node size follow the level (volume within a level adds a little size), a legend at the top of the canvas names the rings, and the tooltip lists each count. The three ways are chips: turning one off recomputes everyone's level without it, so people move outward. The KPI detail line gives how many people have all three and how many have two.
  - A Slack conversation is a thread where, on one day, the speaker changed between the person and the other party at least twice (`MULTI_TURN` in `build.mjs`). One-off replies do not count.
  - A meeting counts only with at most 8 attendees (`SMALL_MEETING` in `build.mjs`).
- **Clickable dimensions.** Under each chart, every dimension is a filled chip in its series color. Clicking a chip turns it into an outline and removes that dimension's data from the chart; clicking again restores it. The last selected chip stays on. Chips are `<button>`s with `aria-pressed`.
- **Beyond the numbers.** Highlights on the left with a colored left border, a date tag and source tags (the `AI notes` tag is amber). Kudos on the right as quote cards; DM kudos show the person and topic without the text. Below both, a "Meetings and commitments" card with four stat tiles and the list of commitments.
- **Text.** Plain labels and sentence case. Every count's definition is in the footnotes.

## 4. SQLite

```bash
node $S/to-sqlite.mjs --dir <report>     # writes <report>/perf.db, one table per JSONL file
sqlite3 <report>/perf.db "select repo, count(*) from prs where merged_at is not null group by 1 order by 2 desc"
```

Tables: `prs`, `reviews` (`direction` is `received` or `given`), `tickets` (`assigned`, `created` flags), `slack` (messages per day per person), `slack_convos` (speaker changes per thread, person and day), `slack_threads`, `meetings` (`people` holds attendee names), `highlights`, `kudos`, `commitments`. Arrays are stored as JSON text. The database is rebuilt from the JSONL files each time, so edit the JSONL, not the database.

## 5. Verify

- `ingest.mjs` row counts look right for the window, and running it a second time does not change the totals.
- Open `index.html` in a real browser: the picker shows the new week, the KPI numbers match the facts (spot-check one with `jq` or SQLite), both charts fit inside their cards, chips filter, and dragging across weeks updates the page without stalls.
- Headless Chrome with `--virtual-time-budget` does not run the animation loop reliably. Use it only for a layout screenshot.
- After changing the page, serve the report folder with the header `Content-Security-Policy: default-src 'self'; style-src-attr 'none'`, load it, and check that the styles apply (bar widths, chip and KPI colors) and the browser console has no policy violations. `grep -c 'style=' index.html report.js` must print 0 for both.

## 6. Report

Give the report path, a table of the window's headline numbers, the top highlights, and the caveats: any source that failed or was skipped, Slack coverage depends on Glean's index, uncertain identity merges, and which highlights rest on AI meeting notes only.
