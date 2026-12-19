#!/usr/bin/env node
// Rolls <dir>/data/*.jsonl up into <dir>/data.js: one object per ISO week (Monday start).
// The page reads only this file, so it never parses or scans the raw facts.
//
//   node build.mjs --dir REPORT
import fs from "node:fs";
import path from "node:path";

const i = process.argv.indexOf("--dir");
const dir = path.resolve(i >= 0 ? process.argv[i + 1] : ".");
const dataDir = path.join(dir, "data");
const rows = kind => { const p = path.join(dataDir, kind + ".jsonl");
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)) : []; };
const meta = JSON.parse(fs.readFileSync(path.join(dataDir, "meta.json"), "utf8"));
if (!meta.coverage.length) throw new Error("meta.json has no coverage; run ingest.mjs first");

const DAY = 864e5;
const monday = d => { const t = Date.parse(d + "T00:00:00Z"); return t - ((new Date(t).getUTCDay() + 6) % 7) * DAY; };
const iso = t => new Date(t).toISOString().slice(0, 10);
const weekId = t => { const thu = new Date(t + 3 * DAY), y = thu.getUTCFullYear();
  return `${y}-W${String(Math.floor((thu - Date.UTC(y, 0, 1)) / (7 * DAY)) + 1).padStart(2, "0")}`; };

const since = meta.coverage.map(c => c.since).sort()[0], until = meta.coverage.map(c => c.until).sort().at(-1);
const covered = d => meta.coverage.some(c => d >= c.since && d <= c.until);
const weeks = [], index = new Map();
for (let t = monday(since); t <= monday(until); t += 7 * DAY) {
  index.set(t, weeks.length);
  weeks.push({ id: weekId(t), start: iso(t), days: Array.from({ length: 7 }, () => [0, 0, 0, 0]), // opened, merged, tickets, slack
    opened: 0, merged: 0, resolved: 0, created: 0, revHuman: 0, revBot: 0, add: 0, del: 0, files: 0, slackSent: 0, threads: 0,
    meetings: 0, meetHours: 0, organized: 0, mergeH: [], reviewH: [], repos: {}, projects: {}, people: {}, invitees: [],
    highlights: [], kudos: [], commitments: [] });
}
// The week and weekday for a date, or null when the date is outside every collected window.
const at = d => { if (!d || !covered(d)) return null; const m = monday(d), w = weeks[index.get(m)];
  return w ? { w, day: Math.round((Date.parse(d + "T00:00:00Z") - m) / DAY) } : null; };
const alias = n => meta.aliases[n] ?? n;
const isBot = n => meta.bots.includes(n);
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };
const person = (w, name, col, n = 1) => { const p = alias(name); if (isBot(p) || p === meta.person || p === meta.slack_name) return;
  (w.people[p] ??= [0, 0, 0, 0, 0])[col] += n; }; // slack messages, reviews of my PRs, my reviews of theirs, multi-turn conversations, small meetings
const MULTI_TURN = 2;    // speaker changes in one thread on one day that make a conversation, not a one-off reply
const SMALL_MEETING = 8; // attendees at most; larger meetings say little about working with one person
const hours = (a, b) => +((Date.parse(b) - Date.parse(a)) / 36e5).toFixed(2);

for (const p of rows("prs")) {
  const c = at(p.date);
  if (c) { c.w.opened++; c.w.days[c.day][0]++; c.w.add += p.additions; c.w.del += p.deletions; c.w.files += p.files;
    if (p.merged_at) c.w.mergeH.push(hours(p.created_at, p.merged_at));
    if (p.first_review_at) c.w.reviewH.push(hours(p.created_at, p.first_review_at)); }
  const m = p.merged_at && at(p.merged_at.slice(0, 10));
  if (m) { m.w.merged++; m.w.days[m.day][1]++; bump(m.w.repos, p.repo); }
}
for (const r of rows("reviews")) {
  const c = at(r.date); if (!c) continue;
  if (r.direction === "received") person(c.w, r.person, 1);
  else { r.bot ? c.w.revBot++ : c.w.revHuman++; if (!r.bot) person(c.w, r.person, 2); }
}
for (const t of rows("tickets")) {
  const done = t.assigned && t.completed_at && at(t.completed_at.slice(0, 10));
  if (done) { done.w.resolved++; done.w.days[done.day][2]++; bump(done.w.projects, t.project ?? "No project"); }
  const made = t.created && at(t.created_at.slice(0, 10));
  if (made) made.w.created++;
}
for (const s of rows("slack")) {
  const c = at(s.date); if (!c) continue;
  if (s.me) { c.w.slackSent += s.messages; c.w.days[c.day][3] += s.messages; } else person(c.w, s.person, 0, s.messages);
}
for (const t of rows("slack_threads")) { const c = at(t.date); if (c) c.w.threads++; }
for (const v of rows("slack_convos")) { const c = at(v.date); if (c && v.turns >= MULTI_TURN) person(c.w, v.person, 3); }
for (const m of rows("meetings")) {
  const c = at(m.date); if (!c) continue;
  c.w.meetings++; c.w.meetHours += m.hours; if (m.organizer_is_me) c.w.organized++;
  for (const e of m.invitees ?? []) if (!c.w.invitees.includes(e)) c.w.invitees.push(e);
  if (m.attendees <= SMALL_MEETING) for (const name of new Set(m.people ?? [])) person(c.w, name, 4);
}
for (const kind of ["highlights", "kudos", "commitments"]) for (const r of rows(kind)) { const c = at(r.date); if (c) c.w[kind].push(r); }
for (const w of weeks) { w.mergeH.sort((a, b) => a - b); w.reviewH.sort((a, b) => a - b); w.meetHours = +w.meetHours.toFixed(2); }
// A window that starts or ends mid-week can leave an empty week at either end.
const empty = w => !(w.opened || w.merged || w.resolved || w.created || w.slackSent || w.meetings || w.highlights.length || w.kudos.length);
while (weeks.length > 1 && empty(weeks[0])) weeks.shift();
while (weeks.length > 1 && empty(weeks.at(-1))) weeks.pop();

const out = { generated: new Date().toISOString(), person: meta.person, since, until, weeks };
fs.writeFileSync(path.join(dir, "data.js"), "window.PERF = " + JSON.stringify(out) + ";\n");
console.log(`data.js: ${weeks.length} weeks (${weeks[0].id} to ${weeks.at(-1).id}), ${(fs.statSync(path.join(dir, "data.js")).size / 1024).toFixed(1)} KB`);
