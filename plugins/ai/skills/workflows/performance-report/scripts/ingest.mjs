#!/usr/bin/env node
// Turns raw collection output into fact rows in <dir>/data/*.jsonl.
// Rows are replaced by id, so re-running a window never duplicates facts.
//
//   node ingest.mjs --dir REPORT --raw RAWDIR --since YYYY-MM-DD --until YYYY-MM-DD \
//        [--person "Full Name" --login github-login --slack-name "Slack Name"]
//   node ingest.mjs --dir REPORT --add kudos=rows.jsonl [--add highlights=rows.jsonl ...]
import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const arg = k => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : undefined; };
const args = k => argv.flatMap((a, i) => a === "--" + k ? [argv[i + 1]] : []);

const dir = path.resolve(arg("dir") ?? ".");
const dataDir = path.join(dir, "data");
fs.mkdirSync(dataDir, { recursive: true });

const readJson = (p, fallback) => fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : fallback;
const readLines = p => fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)) : [];

// Replace rows by id; `merge` combines a new row with the stored one when both exist; `keep` prunes stored and new rows.
function upsert(kind, rows, merge, keep) {
  const file = path.join(dataDir, kind + ".jsonl");
  const byId = new Map(readLines(file).map(r => [r.id, r]));
  for (const r of rows) byId.set(r.id, merge && byId.has(r.id) ? merge(byId.get(r.id), r) : r);
  const out = [...byId.values()].filter(keep ?? (() => true)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.id < b.id ? -1 : 1);
  fs.writeFileSync(file, out.map(r => JSON.stringify(r)).join("\n") + (out.length ? "\n" : ""));
  console.log(`${kind}.jsonl: ${rows.length} rows in, ${out.length} total`);
}

const metaFile = path.join(dataDir, "meta.json");
const meta = readJson(metaFile, {
  person: "", login: "", slack_name: "",
  bots: ["github-actions", "coderabbitai", "devin-ai-integration", "dependabot"],
  aliases: {}, coverage: [], orgs: [],
});
for (const [flag, key] of [["person", "person"], ["login", "login"], ["slack-name", "slack_name"]]) if (arg(flag)) meta[key] = arg(flag);

// Hand-written rows (highlights, kudos, commitments): --add kind=file.jsonl
for (const spec of args("add")) {
  const [kind, file] = spec.split("=");
  const rows = readLines(path.resolve(file));
  for (const r of rows) {
    if (!r.id || !/^\d{4}-\d\d-\d\d$/.test(r.date ?? "")) throw new Error(`${kind}: every row needs an id and a YYYY-MM-DD date: ${JSON.stringify(r)}`);
    if (kind === "kudos" && r.dm) r.text = null; // direct-message text is not stored
  }
  upsert(kind, rows);
}

const raw = arg("raw");
if (raw) {
  const since = arg("since"), until = arg("until");
  if (!since || !until) throw new Error("--raw needs --since and --until");
  if (!meta.login || !meta.person) throw new Error("first run needs --person and --login (and --slack-name when it differs)");
  const inWindow = d => d >= since && d <= until;
  const rawFile = f => path.join(path.resolve(raw), f);
  const isBot = a => !a || a.__typename !== "User" || meta.bots.includes(a.login);
  const day = iso => iso.slice(0, 10);
  // With --org (kept in meta.json), PRs and reviews outside those GitHub owners are left out, and stored ones are removed.
  meta.orgs = [...new Set([...(meta.orgs ?? []), ...args("org")])];
  const owner = url => url.split("/")[3];
  const inOrg = r => !meta.orgs.length || meta.orgs.includes(r.owner);

  if (fs.existsSync(rawFile("prs.json"))) {
    const prs = [], reviews = [];
    for (const n of readJson(rawFile("prs.json"))) {
      if (!n.number) continue;
      const repo = n.repository.name, id = `${repo}#${n.number}`;
      const human = n.reviews.nodes.filter(r => r.submittedAt && !isBot(r.author) && r.author.login !== meta.login);
      const first = human.map(r => r.submittedAt).sort()[0] ?? null;
      if (inWindow(day(n.createdAt)) || (n.mergedAt && inWindow(day(n.mergedAt))))
        prs.push({ id, date: day(n.createdAt), owner: owner(n.url), repo, number: n.number, title: n.title, url: n.url, state: n.state,
          created_at: n.createdAt, merged_at: n.mergedAt, additions: n.additions, deletions: n.deletions, files: n.changedFiles, first_review_at: first });
      for (const r of human) if (inWindow(day(r.submittedAt)))
        reviews.push({ id: `${id}|${r.author.login}|${r.submittedAt}`, date: day(r.submittedAt), direction: "received", person: r.author.name || r.author.login, bot: false, owner: owner(n.url), repo, number: n.number });
    }
    upsert("prs", prs.filter(inOrg), null, inOrg);
    upsert("reviews", reviews.filter(inOrg), null, inOrg);
  }

  if (fs.existsSync(rawFile("reviewed.json"))) {
    const rows = [];
    for (const n of readJson(rawFile("reviewed.json"))) {
      if (!n.number) continue;
      const mine = n.reviews.nodes.map(r => r.submittedAt).filter(t => t && inWindow(day(t))).sort()[0];
      if (!mine) continue;
      const repo = n.repository.name, bot = isBot(n.author);
      rows.push({ id: `${repo}#${n.number}|given`, date: day(mine), direction: "given", person: n.author?.name || n.author?.login || "unknown", bot, owner: owner(n.url), repo, number: n.number });
    }
    upsert("reviews", rows.filter(inOrg), null, inOrg);
  }

  const tickets = [];
  for (const [file, flag] of [["tickets_done.json", "assigned"], ["tickets_created.json", "created"]]) {
    if (!fs.existsSync(rawFile(file))) continue;
    for (const t of readJson(rawFile(file)).issues ?? [])
      tickets.push({ id: t.id, date: day(t.completedAt ?? t.createdAt), title: t.title, team: t.team, project: t.project ?? null, url: t.url,
        created_at: t.createdAt, completed_at: t.completedAt ?? null, assigned: flag === "assigned", created: flag === "created" });
  }
  if (tickets.length) upsert("tickets", tickets, (old, cur) => ({ ...old, ...cur, assigned: old.assigned || cur.assigned, created: old.created || cur.created }));

  if (fs.existsSync(rawFile("slack_docs.ndjson"))) {
    const counts = new Map(), threads = [], convos = [], me = meta.slack_name || meta.person;
    for (const doc of readLines(rawFile("slack_docs.ndjson"))) {
      let last = null;
      const byDay = new Map(); // date -> speakers in order
      for (const line of doc.text ?? []) {
        const m = /^(?:> )?(.{2,60}?) \((\d{4}-\d\d-\d\d) \d\d:\d\d\): /.exec(line);
        if (!m || !inWindow(m[2])) continue;
        const key = `${m[2]}|${m[1]}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
        if (!byDay.has(m[2])) byDay.set(m[2], []);
        byDay.get(m[2]).push(m[1]);
        if (!last || m[2] > last) last = m[2];
      }
      const dm = /^(Conversation|DM)/.test(doc.container ?? "");
      if (last) threads.push({ id: doc.url, date: last, channel: doc.container, dm });
      // A conversation: within one thread on one day, how many times the speaker changed between me and one other person.
      for (const [date, speakers] of byDay) for (const person of new Set(speakers)) {
        if (person === me || !speakers.includes(me)) continue;
        let turns = 0, prev = null;
        for (const s of speakers) if (s === me || s === person) { if (prev && s !== prev) turns++; prev = s; }
        if (turns) convos.push({ id: `${doc.url}|${person}|${date}`, date, person, turns, dm });
      }
    }
    upsert("slack", [...counts].map(([id, messages]) => { const [date, person] = id.split("|");
      return { id, date, person, me: person === me, messages }; }));
    upsert("slack_threads", threads);
    upsert("slack_convos", convos);
  }

  if (fs.existsSync(rawFile("calendar.json"))) {
    const seen = new Set(), rows = [];
    for (const acct of readJson(rawFile("calendar.json")).accounts ?? []) for (const cal of acct.calendars ?? []) for (const e of cal.events ?? []) {
      if (!e.isMeeting || (e.attendees ?? []).length < 2 || e.responseStatus === "declined" || e.period?.type !== "DATE_TIME" || seen.has(e.eventId)) continue;
      seen.add(e.eventId);
      const start = e.period.start.dateTime, end = e.period.end.dateTime;
      if (!inWindow(day(start))) continue;
      rows.push({ id: e.eventId, date: day(start), title: e.summary, start, end, hours: +((Date.parse(end) - Date.parse(start)) / 36e5).toFixed(2),
        attendees: e.attendees.length, organizer_is_me: !!e.organizer?.isSelf, invitees: e.attendees.map(a => a.email).filter(Boolean),
        // Names of the other attendees, from the calendar or from first.last@ addresses; group addresses are skipped.
        people: e.attendees.filter(a => !a.isSelf && a.email).map(a => a.displayName && !/[-_@]/.test(a.displayName) ? a.displayName
          : /^[a-z]+\.[a-z-]+@/.test(a.email) ? a.email.split("@")[0].split(".").map(p => p[0].toUpperCase() + p.slice(1)).join(" ") : null).filter(Boolean) });
    }
    upsert("meetings", rows);
  }

  if (!meta.coverage.some(c => c.since === since && c.until === until)) meta.coverage.push({ since, until });
  meta.coverage.sort((a, b) => a.since < b.since ? -1 : 1);
}

fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + "\n");
