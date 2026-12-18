#!/usr/bin/env node
// Loads <dir>/data/*.jsonl into <dir>/perf.db, one table per file, replacing each table.
// Columns are the union of the rows' keys; arrays and objects are stored as JSON text.
//
//   node to-sqlite.mjs --dir REPORT
//   sqlite3 REPORT/perf.db "select repo, count(*) from prs where merged_at is not null group by 1 order by 2 desc"
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const i = process.argv.indexOf("--dir");
const dir = path.resolve(i >= 0 ? process.argv[i + 1] : ".");
const dataDir = path.join(dir, "data");
const db = new DatabaseSync(path.join(dir, "perf.db"));
const q = s => `"${s.replace(/"/g, '""')}"`;

for (const file of fs.readdirSync(dataDir).filter(f => f.endsWith(".jsonl")).sort()) {
  const table = path.basename(file, ".jsonl");
  const rows = fs.readFileSync(path.join(dataDir, file), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
  if (!rows.length) continue;
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))];
  db.exec(`DROP TABLE IF EXISTS ${q(table)}; CREATE TABLE ${q(table)} (${cols.map(c => q(c) + (c === "id" ? " PRIMARY KEY" : "")).join(", ")})`);
  const insert = db.prepare(`INSERT INTO ${q(table)} VALUES (${cols.map(() => "?").join(", ")})`);
  db.exec("BEGIN");
  for (const r of rows) insert.run(...cols.map(c => { const v = r[c];
    return v == null ? null : typeof v === "object" ? JSON.stringify(v) : typeof v === "boolean" ? +v : v; }));
  db.exec("COMMIT");
  console.log(`${table}: ${rows.length} rows`);
}
db.close();
