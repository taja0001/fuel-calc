// scripts/analysis/extract.mjs — one pass over the git archive of data/prices.json.
// Copyright (c) 2026 the owner of whichpump.co.uk. All rights reserved — see LICENSE.
//
// The hourly price commits are an accidental archive of every price move on ~8,000 UK
// forecourts. This walks it once (about 90 seconds for five months) and writes compact
// files that analyse.mjs then questions in seconds. Starts at 2026-08-01 by default:
// from then on every record carries `pu`, the minute the feed says its price last
// moved, and the fetcher's cleaning rules were already in force.
//
// Run from the repo root, writing OUTSIDE the repo (the files total ~35 MB):
//   node scripts/analysis/extract.mjs /tmp/fuel-archive [sinceISO]
//   node scripts/analysis/analyse.mjs /tmp/fuel-archive
//
// Writes into the folder given as argv[2]:
//   stations.json  [{key, brand, name, postcode, lat, lng, sm, mw, first, last}]
//   events.json    every observed price change: [stationIdx, gradeIdx, tSnap, tPu, p0, p1, snapGapMin, seenGapMin]
//   closes.json    {days:[...], E10:[[...per station per day]], B7:[[...]]}  (last snapshot of each UTC day)
//   snaps.json     [[tSnapMin, stationCount]] — to find gaps
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const out = process.argv[2];
const SINCE = Date.parse(process.argv[3] || "2026-08-01T00:00:00Z");
mkdirSync(out, { recursive: true });

const GRADES = ["E10", "B7"];
const PRICE_MIN = 50, PRICE_MAX = 400;
const UK = { minLat: 49.0, maxLat: 61.2, minLng: -8.8, maxLng: 2.1 };
const MIN_STATIONS = 1000;

const commits = execFileSync("git", ["log", "--reverse", "--format=%H %at", "--", "data/prices.json"],
  { encoding: "utf8" }).trim().split("\n").map(l => { const [sha, at] = l.split(" "); return { sha, at: Number(at) * 1000 }; })
  .filter(c => c.at >= SINCE - 3600e3);

const idx = new Map();           // key -> station index
const stations = [];
const last = [];                 // per station: {p:[E10,B7], seen: tSnapMin}
const events = [];
const snaps = [];
const days = [];                 // UTC dates, in order
const closeE10 = [], closeB7 = [];   // per station: array aligned with days
let curDay = null, dayState = null;  // dayState: Map stationIdx -> [E10,B7] from the day's latest snapshot

function flushDay() {
  if (!curDay) return;
  const d = days.length; days.push(curDay);
  for (const [i, p] of dayState) {
    (closeE10[i] ||= [])[d] = p[0] ?? null;
    (closeB7[i] ||= [])[d] = p[1] ?? null;
  }
}

let prevSnap = null, n = 0, skipped = 0;
const t0 = Date.now();
for (const c of commits) {
  let j;
  try {
    j = JSON.parse(execFileSync("git", ["show", `${c.sha}:data/prices.json`], { encoding: "utf8", maxBuffer: 64 << 20 }));
  } catch { skipped++; continue; }
  const list = j.stations || [];
  if (list.length < MIN_STATIONS) { skipped++; continue; }
  const tMs = Date.parse(j.generated_at) || c.at;
  if (tMs < SINCE) continue;
  const tSnap = Math.round(tMs / 60000);
  const day = new Date(tMs).toISOString().slice(0, 10);
  if (day !== curDay) { flushDay(); curDay = day; }
  dayState = new Map();
  const snapGap = prevSnap === null ? 0 : tSnap - prevSnap;

  for (const s of list) {
    if (!(s.lat >= UK.minLat && s.lat <= UK.maxLat && s.lng >= UK.minLng && s.lng <= UK.maxLng)) continue;
    const key = `${s.postcode}|${s.brand}|${s.name}`;
    let i = idx.get(key);
    if (i === undefined) {
      i = stations.length; idx.set(key, i);
      stations.push({ key, brand: s.brand, name: s.name, postcode: s.postcode, lat: s.lat, lng: s.lng, sm: s.sm ? 1 : 0, mw: s.mw ? 1 : 0, first: tSnap, last: tSnap });
      last.push(null);
    }
    const st = stations[i]; st.last = tSnap; if (s.sm) st.sm = 1; if (s.mw) st.mw = 1;
    const now = GRADES.map(g => { const p = s.prices?.[g]; return (p >= PRICE_MIN && p <= PRICE_MAX) ? p : null; });
    const prev = last[i];
    if (prev) {
      for (let g = 0; g < GRADES.length; g++) {
        if (now[g] !== null && prev.p[g] !== null && now[g] !== prev.p[g]) {
          const pu = typeof s.pu === "number" ? s.pu : (s.pu && s.pu[GRADES[g]]) || 0;
          events.push([i, g, tSnap, pu, prev.p[g], now[g], snapGap, tSnap - prev.seen]);
        }
      }
    }
    // a grade missing this hour keeps its last known price for change-detection,
    // but is not carried into the day's close
    last[i] = { p: now.map((p, g) => p ?? (prev ? prev.p[g] : null)), seen: tSnap };
    dayState.set(i, now);
  }
  snaps.push([tSnap, list.length]);
  prevSnap = tSnap;
  if (++n % 500 === 0) console.log(`${n} snapshots, ${events.length} events, ${stations.length} stations, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
flushDay();

const pad = a => { const r = new Array(days.length).fill(null); (a || []).forEach((v, d) => { if (v != null) r[d] = v; }); return r; };
writeFileSync(`${out}/stations.json`, JSON.stringify(stations));
writeFileSync(`${out}/events.json`, JSON.stringify(events));
writeFileSync(`${out}/snaps.json`, JSON.stringify(snaps));
writeFileSync(`${out}/closes.json`, JSON.stringify({ days, E10: stations.map((_, i) => pad(closeE10[i])), B7: stations.map((_, i) => pad(closeB7[i])) }));
console.log(`done: ${n} snapshots (${skipped} skipped), ${days.length} days ${days[0]}..${days.at(-1)}, ${stations.length} stations, ${events.length} events, ${((Date.now() - t0) / 1000).toFixed(0)}s`);
