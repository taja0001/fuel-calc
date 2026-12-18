// scripts/analysis/analyse.mjs — the five offline questions from
// plans/price-history-plan.md §7, asked of the files extract.mjs wrote.
// Copyright (c) 2026 the owner of whichpump.co.uk. All rights reserved — see LICENSE.
//
//   node scripts/analysis/analyse.mjs /tmp/fuel-archive
//
// Prints a plain-text report. Nothing here feeds the site. First run 2026-12-18, once
// the archive held a full cycle (a rise to 4 Oct 2026 and the fall after it); the
// findings are written up in the plan. SURGE below is the one hand-set date — the
// Monday the rise took off — so re-check it against the weekly table before trusting
// the "first move" lines on a later cycle.
import { readFileSync } from "node:fs";
const D = process.argv[2];
const stations = JSON.parse(readFileSync(`${D}/stations.json`));
const events = JSON.parse(readFileSync(`${D}/events.json`));     // [i, g, tSnap, tPu, p0, p1, snapGap, seenGap]
const closes = JSON.parse(readFileSync(`${D}/closes.json`));
const days = closes.days, ND = days.length;
const dIdx = new Map(days.map((d, i) => [d, i]));
const GR = ["E10", "B7"];
const dayOf = m => new Date(m * 60000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const median = a => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const f1 = x => Number.isFinite(x) ? x.toFixed(1) : "  - ", f2 = x => Number.isFinite(x) ? x.toFixed(2) : "  - ";
const P = (...a) => console.log(...a);

// national daily average
const nat = g => days.map((_, d) => { let s = 0, n = 0; for (const r of closes[g]) if (r[d] != null) { s += r[d]; n++; } return s / n; });
const natE10 = nat("E10"), natB7 = nat("B7");
const peakDay = days[natE10.indexOf(Math.max(...natE10))];
const SURGE = "2026-08-31";                       // week the rise took off (see weekly table)
const inRise = d => d >= SURGE && d <= peakDay, inFall = d => d > peakDay;

// ───────────────────────────────────────────── 1. rockets and feathers
P("════ 1. ROCKETS AND FEATHERS ════");
P(`E10 national: ${f1(natE10[0])}p on ${days[0]} → peak ${f1(Math.max(...natE10))}p on ${peakDay} → ${f1(natE10.at(-1))}p on ${days.at(-1)}`);
P(`B7  national: ${f1(natB7[0])}p → peak ${f1(Math.max(...natB7))}p on ${days[natB7.indexOf(Math.max(...natB7))]} → ${f1(natB7.at(-1))}p`);
for (const [gi, g] of GR.entries()) {
  const series = gi ? natB7 : natE10;
  let up = [-1, ""], dn = [1, ""];
  for (let d = 0; d < ND; d++) { const j = dIdx.get(addDays(days[d], -7)); if (j === undefined) continue; const ch = series[d] - series[j]; if (ch > up[0]) up = [ch, days[d]]; if (ch < dn[0]) dn = [ch, days[d]]; }
  P(`${g}: fastest 7-day rise +${f2(up[0])}p (to ${up[1]}); fastest 7-day fall ${f2(dn[0])}p (to ${dn[1]})`);
  const clean = events.filter(e => e[1] === gi && e[7] <= 180);
  const rises = clean.filter(e => e[5] > e[4] && inRise(dayOf(e[2]))).map(e => e[5] - e[4]);
  const falls = clean.filter(e => e[5] < e[4] && inFall(dayOf(e[2]))).map(e => e[4] - e[5]);
  const allR = events.filter(e => e[1] === gi && e[5] > e[4]), allF = events.filter(e => e[1] === gi && e[5] < e[4]);
  const nRise = allR.filter(e => inRise(dayOf(e[2]))).length, nFallInRise = allF.filter(e => inRise(dayOf(e[2]))).length;
  const nFall = allF.filter(e => inFall(dayOf(e[2]))).length, nRiseInFall = allR.filter(e => inFall(dayOf(e[2]))).length;
  P(`   rising phase (${SURGE}..${peakDay}): ${nRise} rises vs ${nFallInRise} falls = ${f1(nRise / nFallInRise)}:1`);
  P(`   falling phase (after ${peakDay}):      ${nFall} falls vs ${nRiseInFall} rises = ${f1(nFall / nRiseInFall)}:1`);
  const sh = (a, f) => (100 * a.filter(f).length / a.length).toFixed(0) + "%";
  P(`   size of a rise in the rising phase:  median ${f1(median(rises))}p  mean ${f2(mean(rises))}p  (${sh(rises, x => x <= 1.01)} are ≤1p, ${sh(rises, x => x >= 2.99)} are ≥3p)  n=${rises.length}`);
  P(`   size of a fall in the falling phase: median ${f1(median(falls))}p  mean ${f2(mean(falls))}p  (${sh(falls, x => x <= 1.01)} are ≤1p, ${sh(falls, x => x >= 2.99)} are ≥3p)  n=${falls.length}`);
}
// how quickly did forecourts make their FIRST move after each turn? (E10, stations present throughout)
{
  const present = new Set(); closes.E10.forEach((r, i) => { if (r[dIdx.get("2026-08-24")] != null && r.at(-1) != null) present.add(i); });
  const first = (from, dir) => { const m = new Map(); for (const e of events) { if (e[1] !== 0 || !present.has(e[0])) continue; const d = dayOf(e[3] || e[2]); if (d < from) continue; if (Math.sign(e[5] - e[4]) !== dir) continue; if (!m.has(e[0]) || d < m.get(e[0])) m.set(e[0], d); } return m; };
  const share = (m, from, n) => (100 * [...m.values()].filter(d => d <= addDays(from, n)).length / present.size).toFixed(0) + "%";
  const up = first(SURGE, 1), dn = first(addDays(peakDay, 1), -1);
  P(`First move after each turn, E10, ${present.size} forecourts present throughout:`);
  P(`   share that had RAISED at least once within N days of ${SURGE}:   3d ${share(up, SURGE, 3)}  7d ${share(up, SURGE, 7)}  14d ${share(up, SURGE, 14)}  21d ${share(up, SURGE, 21)}  28d ${share(up, SURGE, 28)}`);
  P(`   share that had CUT at least once within N days of the ${peakDay} peak: 3d ${share(dn, peakDay, 3)}  7d ${share(dn, peakDay, 7)}  14d ${share(dn, peakDay, 14)}  21d ${share(dn, peakDay, 21)}  28d ${share(dn, peakDay, 28)}  35d ${share(dn, peakDay, 35)}`);
  P(`   national E10 change over those same windows: rise +${f1(natE10[dIdx.get(addDays(SURGE, 7))] - natE10[dIdx.get(addDays(SURGE, -1))])}p in 7d, +${f1(natE10[dIdx.get(addDays(SURGE, 28))] - natE10[dIdx.get(addDays(SURGE, -1))])}p in 28d;  fall ${f1(natE10[dIdx.get(addDays(peakDay, 7))] - natE10[dIdx.get(peakDay)])}p in 7d, ${f1(natE10[dIdx.get(addDays(peakDay, 28))] - natE10[dIdx.get(peakDay)])}p in 28d`);
}

// ───────────────────────────────────────────── 2. who moves first
P("\n════ 2. WHO MOVES FIRST ════");
const norm = b => { const B = String(b || "").toUpperCase().trim();
  for (const [re, n] of [[/^BP\b/, "BP"], [/^SHELL/, "SHELL"], [/^ESSO/, "ESSO"], [/^TEXACO/, "TEXACO"], [/^TESCO/, "TESCO"], [/^SAINSBURY/, "SAINSBURY'S"], [/^ASDA/, "ASDA"], [/^MORRISONS/, "MORRISONS"], [/^JET\b/, "JET"], [/^GULF/, "GULF"], [/^APPLEGREEN/, "APPLEGREEN"], [/^COSTCO/, "COSTCO"], [/^MURCO/, "MURCO"], [/^HARVEST/, "HARVEST"], [/^ESSAR/, "ESSAR"], [/^VALERO/, "VALERO"]]) if (re.test(B)) return n;
  return B || "(none)"; };
const brandOf = stations.map(s => norm(s.brand));
const lastD = ND - 1;
const brandCount = new Map(); stations.forEach((s, i) => { if (closes.E10[i][lastD] != null) brandCount.set(brandOf[i], (brandCount.get(brandOf[i]) || 0) + 1); });
const top = [...brandCount].sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
const groupAvg = (pred, g = "E10") => days.map((_, d) => { let s = 0, n = 0; closes[g].forEach((r, i) => { if (r[d] != null && pred(i)) { s += r[d]; n++; } }); return n >= 20 ? s / n : NaN; });
const groups = [["SUPERMARKETS (flag)", i => stations[i].sm === 1 && !stations[i].mw], ["ALL OTHERS", i => stations[i].sm !== 1 && !stations[i].mw], ...top.map(b => [b, i => brandOf[i] === b && !stations[i].mw])];
const baseD = dIdx.get(addDays(SURGE, -1)), pkD = dIdx.get(peakDay);
P(`E10. "half-way up" = first day the group's average had made half its ${days[baseD]}→${peakDay} rise; "2p off" = first day ≥2p below its own peak; "half-way down" = half of its peak→latest fall.`);
P("   group                  sites  30 Aug   peak(date)        latest | half-way up | 2p off peak | half-way down | vs national now");
const rows = [];
for (const [name, pred] of groups) {
  const a = groupAvg(pred); const n = stations.filter((s, i) => pred(i) && closes.E10[i][lastD] != null).length;
  let pk = -1, pkI = 0; a.forEach((v, d) => { if (v > pk) { pk = v; pkI = d; } });
  const halfUp = days.find((_, d) => d > baseD && a[d] >= a[baseD] + 0.5 * (a[pkD] - a[baseD]));
  const off2 = days.find((_, d) => d > pkI && a[d] <= pk - 2);
  const halfDn = days.find((_, d) => d > pkI && a[d] <= pk - 0.5 * (pk - a[lastD]));
  rows.push({ name, halfUp, off2, halfDn });
  P(`   ${name.padEnd(22)} ${String(n).padStart(5)}  ${f1(a[baseD]).padStart(6)}  ${f1(pk).padStart(6)} (${days[pkI]})  ${f1(a[lastD]).padStart(6)} | ${halfUp}  | ${off2}  | ${halfDn}    | ${(a[lastD] - natE10[lastD] >= 0 ? "+" : "") + f1(a[lastD] - natE10[lastD])}p`);
}
{ // lead-lag of daily changes, supermarkets vs the rest
  const sm = groupAvg(groups[0][1]), ot = groupAvg(groups[1][1]);
  const diff = a => days.map((d, i) => (i > 0 && days[i - 1] === addDays(d, -1)) ? a[i] - a[i - 1] : NaN);
  const ds = diff(sm), dOther = diff(ot);
  const corr = k => { const x = [], y = []; for (let i = 0; i < ND; i++) { const j = dIdx.get(addDays(days[i], k)); if (j === undefined) continue; if (Number.isFinite(ds[i]) && Number.isFinite(dOther[j])) { x.push(ds[i]); y.push(dOther[j]); } } const mx = mean(x), my = mean(y); let a = 0, b = 0, c = 0; for (let i = 0; i < x.length; i++) { a += (x[i] - mx) * (y[i] - my); b += (x[i] - mx) ** 2; c += (y[i] - my) ** 2; } return a / Math.sqrt(b * c); };
  P("Daily change in the supermarket average against the others' daily change k days LATER (k<0: others moved first):");
  P("   " + [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map(k => `k=${k}: ${f2(corr(k))}`).join("  "));
  const gap = days.map((_, d) => ot[d] - sm[d]);
  const m = (from, to) => mean(gap.filter((_, d) => days[d] >= from && days[d] <= to));
  P(`Supermarket discount to the others (E10): Aug ${f1(m("2026-08-01", "2026-08-30"))}p | rising phase ${f1(m(SURGE, peakDay))}p | Oct after peak ${f1(m(addDays(peakDay, 1), "2026-10-31"))}p | Nov ${f1(m("2026-11-01", "2026-11-30"))}p | Dec ${f1(m("2026-12-01", "2026-12-31"))}p`);
}

// ───────────────────────────────────────────── 3. day of week, hour of day
P("\n════ 3. DAY OF WEEK AND HOUR OF DAY (UK local time, E10) ════");
{
  const BST_END = Date.parse("2026-10-25T01:00:00Z") / 60000;
  const local = m => new Date((m + (m < BST_END ? 60 : 0)) * 60000);
  const timed = events.filter(e => e[1] === 0 && e[3] > 0 && e[7] <= 90 && e[2] - e[3] >= 0 && e[2] - e[3] <= 90);
  const R = timed.filter(e => e[5] > e[4]), F = timed.filter(e => e[5] < e[4]);
  const hist = (a, f, n) => { const h = new Array(n).fill(0); for (const e of a) h[f(local(e[3]))]++; return h.map(x => 100 * x / a.length); };
  const hr = hist(R, d => d.getUTCHours(), 24), hf = hist(F, d => d.getUTCHours(), 24);
  P(`timed changes: ${R.length} rises, ${F.length} falls`);
  P("   hour     " + [...Array(24).keys()].map(h => String(h).padStart(4)).join(""));
  P("   rises %  " + hr.map(x => x.toFixed(0).padStart(4)).join(""));
  P("   falls %  " + hf.map(x => x.toFixed(0).padStart(4)).join(""));
  const band = (h, a, b) => h.slice(a, b).reduce((x, y) => x + y, 0).toFixed(0) + "%";
  P(`   rises: ${band(hr, 0, 6)} overnight (00-06), ${band(hr, 6, 12)} morning (06-12), ${band(hr, 12, 18)} afternoon, ${band(hr, 18, 24)} evening`);
  P(`   falls: ${band(hf, 0, 6)} overnight (00-06), ${band(hf, 6, 12)} morning (06-12), ${band(hf, 12, 18)} afternoon, ${band(hf, 18, 24)} evening`);
  // the two busiest hours are a few chains repricing in bulk — say which
  const all = [...R, ...F], byBrand = new Map(); for (const e of all) byBrand.set(brandOf[e[0]], (byBrand.get(brandOf[e[0]]) || 0) + 1);
  const hrAll = new Array(24).fill(0); for (const e of all) hrAll[local(e[3]).getUTCHours()]++;
  for (const h of [...hrAll.keys()].sort((a, b) => hrAll[b] - hrAll[a]).slice(0, 2)) {
    const m = new Map(); for (const e of all) if (local(e[3]).getUTCHours() === h) m.set(brandOf[e[0]], (m.get(brandOf[e[0]]) || 0) + 1);
    P(`   ${String(h).padStart(2, "0")}:00 holds ${(100 * hrAll[h] / all.length).toFixed(0)}% of all changes; share of each chain's own changes made in that hour: ` + [...m].filter(([b]) => byBrand.get(b) >= 2000).map(([b, c]) => [b, c / byBrand.get(b)]).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([b, f]) => `${b} ${(100 * f).toFixed(0)}%`).join(", "));
  }
  // weekday, normalised by how many of each weekday were fully observed in the phase
  const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const wd = d => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
  const snapsPerDay = new Map(); for (const s of JSON.parse(readFileSync(`${D}/snaps.json`))) { const d = dayOf(s[0]); snapsPerDay.set(d, (snapsPerDay.get(d) || 0) + 1); }
  const fullDays = days.filter(d => (snapsPerDay.get(d) || 0) >= 20);
  const perWd = (a, phase) => { const c = new Array(7).fill(0), n = new Array(7).fill(0); for (const d of fullDays) if (phase(d)) n[wd(d)]++; const ok = new Set(fullDays.filter(phase)); for (const e of a) { const d = local(e[3]).toISOString().slice(0, 10); if (ok.has(d)) c[wd(d)]++; } const per = c.map((x, i) => x / n[i]); const tot = per.reduce((x, y) => x + y, 0); return per.map(x => 100 * x / tot); };
  P("   weekday             " + WD.map(x => x.padStart(5)).join(""));
  P("   rises (rising ph) % " + perWd(R, inRise).map(x => x.toFixed(0).padStart(5)).join(""));
  P("   falls (falling ph)% " + perWd(F, inFall).map(x => x.toFixed(0).padStart(5)).join(""));
  // is any weekday actually cheaper? national average against its own centred 7-day mean
  const dev = new Array(7).fill(0).map(() => []);
  for (let d = 0; d < ND; d++) { const w = []; for (let k = -3; k <= 3; k++) { const j = dIdx.get(addDays(days[d], k)); if (j !== undefined) w.push(natE10[j]); } if (w.length === 7) dev[wd(days[d])].push(natE10[d] - mean(w)); }
  P("   national E10 vs its own 7-day average, by weekday (p): " + WD.map((x, i) => `${x} ${(mean(dev[i]) >= 0 ? "+" : "") + f2(mean(dev[i]))}`).join("  "));
}

// ───────────────────────────────────────────── 4. regional spread
P("\n════ 4. REGIONAL SPREAD (E10 unless said) ════");
{
  const area = s => (/^[A-Z]+/.exec(s.postcode || "") || ["?"])[0];
  const SCOT = new Set("AB DD DG EH FK G HS IV KA KW KY ML PA PH TD ZE".split(" ")), WAL = new Set("CF LD LL NP SA".split(" ")), LON = new Set("E EC N NW SE SW W WC".split(" "));
  const nation = s => { const a = area(s); return a === "BT" ? "N. Ireland" : SCOT.has(a) ? "Scotland" : WAL.has(a) ? "Wales" : "England"; };
  const months = [["Aug", "2026-08-01", "2026-08-31"], ["Sep", "2026-09-01", "2026-09-30"], ["Oct", "2026-10-01", "2026-10-31"], ["Nov", "2026-11-01", "2026-11-30"], ["Dec 1-18", "2026-12-01", "2026-12-31"]];
  const periodMean = (pred, from, to, g = "E10") => { let s = 0, n = 0; for (let d = 0; d < ND; d++) { if (days[d] < from || days[d] > to) continue; closes[g].forEach((r, i) => { if (r[d] != null && pred(i)) { s += r[d]; n++; } }); } return n ? s / n : NaN; };
  const notMw = i => !stations[i].mw;
  P("   monthly average          " + months.map(m => m[0].padStart(9)).join(""));
  for (const nm of ["England", "Scotland", "Wales", "N. Ireland"]) {
    const n = stations.filter((s, i) => nation(s) === nm && closes.E10[i][lastD] != null).length;
    P(`   ${(nm + " (" + n + ")").padEnd(24)} ` + months.map(m => f1(periodMean(i => nation(stations[i]) === nm && notMw(i), m[1], m[2])).padStart(9)).join(""));
  }
  P(`   ${"N. Ireland minus England".padEnd(24)} ` + months.map(m => ((x) => (x >= 0 ? "+" : "") + f1(x))(periodMean(i => nation(stations[i]) === "N. Ireland" && notMw(i), m[1], m[2]) - periodMean(i => nation(stations[i]) === "England" && notMw(i), m[1], m[2])).padStart(9)).join(""));
  P(`   ${"  same, diesel".padEnd(24)} ` + months.map(m => ((x) => (x >= 0 ? "+" : "") + f1(x))(periodMean(i => nation(stations[i]) === "N. Ireland" && notMw(i), m[1], m[2], "B7") - periodMean(i => nation(stations[i]) === "England" && notMw(i), m[1], m[2], "B7")).padStart(9)).join(""));
  P(`   ${"London minus rest of Eng".padEnd(24)} ` + months.map(m => ((x) => (x >= 0 ? "+" : "") + f1(x))(periodMean(i => LON.has(area(stations[i])) && notMw(i), m[1], m[2]) - periodMean(i => nation(stations[i]) === "England" && !LON.has(area(stations[i])) && notMw(i), m[1], m[2])).padStart(9)).join(""));
  P(`   ${"motorway services prem.".padEnd(24)} ` + months.map(m => ((x) => "+" + f1(x))(periodMean(i => stations[i].mw === 1, m[1], m[2]) - periodMean(notMw, m[1], m[2])).padStart(9)).join(""));
  // postcode areas
  const areas = new Map(); stations.forEach((s, i) => { if (stations[i].mw) return; const a = area(s); (areas.get(a) || areas.set(a, []).get(a)).push(i); });
  const areaMean = (from, to) => { const m = new Map(); for (const [a, idx] of areas) { const set = new Set(idx); let s = 0, n = 0, sites = 0; for (const i of idx) { let has = false; for (let d = 0; d < ND; d++) { if (days[d] < from || days[d] > to) continue; const p = closes.E10[i][d]; if (p != null) { s += p; n++; has = true; } } if (has) sites++; } if (sites >= 20) m.set(a, [s / n, sites]); } return m; };
  const recent = areaMean(addDays(days.at(-1), -29), days.at(-1)), aug = areaMean("2026-08-01", "2026-08-31");
  const sorted = [...recent].sort((a, b) => a[1][0] - b[1][0]);
  const natRecent = mean(sorted.map(x => x[1][0]));
  P(`   postcode areas with ≥20 forecourts, last 30 days (${sorted.length} areas, spread ${f1(sorted.at(-1)[1][0] - sorted[0][1][0])}p):`);
  P("      cheapest: " + sorted.slice(0, 6).map(([a, [p, n]]) => `${a} ${f1(p)}p (${n})`).join(", "));
  P("      dearest:  " + sorted.slice(-6).reverse().map(([a, [p, n]]) => `${a} ${f1(p)}p (${n})`).join(", "));
  // persistence: rank correlation, August vs last 30 days
  const common = [...recent.keys()].filter(a => aug.has(a));
  const rank = m => { const o = common.map(a => [a, m.get(a)[0]]).sort((x, y) => x[1] - y[1]); return new Map(o.map(([a], r) => [a, r])); };
  const r1 = rank(aug), r2 = rank(recent); const n = common.length; let d2 = 0; for (const a of common) d2 += (r1.get(a) - r2.get(a)) ** 2;
  P(`      does the ranking persist? Spearman rank correlation, August vs last 30 days: ${f2(1 - 6 * d2 / (n * (n * n - 1)))} across ${n} areas`);
  const augSorted = [...aug].sort((a, b) => a[1][0] - b[1][0]);
  P("      cheapest in August: " + augSorted.slice(0, 6).map(([a, [p]]) => `${a} ${f1(p)}p`).join(", ") + "   dearest: " + augSorted.slice(-6).reverse().map(([a, [p]]) => `${a} ${f1(p)}p`).join(", "));
}

// ───────────────────────────────────────────── 5. backtest of the app's advice
P("\n════ 5. BACKTEST: true-cost pick vs the nearest forecourt (E10) ════");
{
  const LPG = 4.54609, DETOUR = 1.3, MPG = 46, FILL = 37.5;
  const toRad = d => d * Math.PI / 180;
  const hav = (aLat, aLng, bLat, bLng) => { const dLat = toRad(bLat - aLat), dLng = toRad(bLng - aLng); const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2; return 3958.8 * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)); };
  const rng = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const total = (p, sl) => FILL * p / 100 + (2 * sl * DETOUR) / MPG * LPG * p / 100;
  const fillDays = []; for (let d = "2026-08-01"; d <= days.at(-1); d = addDays(d, 7)) if (dIdx.has(d)) fillDays.push(d);
  const live = stations.map((s, i) => i).filter(i => closes.E10[i][lastD] != null && !stations[i].mw);
  function run(label, minOff, maxOff, radius, N = 3000) {
    const r = rng(20261218), origins = [];
    for (let k = 0; k < N; k++) { const s = stations[live[Math.floor(r() * live.length)]]; const dist = minOff + r() * (maxOff - minOff), brg = r() * 2 * Math.PI; origins.push({ lat: s.lat + dist * Math.cos(brg) / 69.0, lng: s.lng + dist * Math.sin(brg) / (69.0 * Math.cos(toRad(s.lat))) }); }
    const save = [], saveNaive = [], sameAsNearest = [], extraMiles = [], nearestDist = [], perOrigin = new Map(); let none = 0;
    for (const day of fillDays) {
      const d = dIdx.get(day);
      const pool = []; closes.E10.forEach((row, i) => { if (row[d] != null && !stations[i].mw) pool.push([stations[i].lat, stations[i].lng, row[d]]); });
      origins.forEach((o, oi) => {
        const dLat = radius / 69.0, dLng = radius / (69.0 * Math.cos(toRad(o.lat)));
        let near = null, best = null, cheap = null;
        for (const [la, ln, p] of pool) {
          if (Math.abs(la - o.lat) > dLat || Math.abs(ln - o.lng) > dLng) continue;
          const sl = hav(o.lat, o.lng, la, ln); if (sl > radius) continue;
          const t = total(p, sl);
          if (!near || sl < near.sl) near = { sl, t, p };
          if (!best || t < best.t) best = { sl, t, p };
          if (!cheap || p < cheap.p || (p === cheap.p && sl < cheap.sl)) cheap = { sl, t, p };
        }
        if (!near) { none++; return; }
        save.push(near.t - best.t); saveNaive.push(cheap.t - best.t); sameAsNearest.push(best.sl === near.sl ? 1 : 0);
        extraMiles.push((best.sl - near.sl) * DETOUR * 2); nearestDist.push(near.sl);
        perOrigin.set(oi, (perOrigin.get(oi) || 0) + (near.t - best.t));
      });
    }
    const yr = [...perOrigin.values()].map(v => v / fillDays.length * 52);
    P(`   ${label}: ${save.length} fills (${fillDays.length} weekly fills × ${N} homes; ${none} had no forecourt in range)`);
    P(`      saving per fill vs nearest: mean £${f2(mean(save))}, median £${f2(median(save))}, top tenth ≥ £${f2(pct(save, 0.9))}; nearest was already the best pick in ${(100 * mean(sameAsNearest)).toFixed(0)}% of fills`);
    P(`      per home per year at one fill a week: mean £${f1(mean(yr))}, median £${f1(median(yr))}, a quarter of homes ≥ £${f1(pct(yr, 0.75))}, a tenth ≥ £${f1(pct(yr, 0.9))}`);
    P(`      extra driving when it sends you past the nearest: median ${f1(median(extraMiles.filter(x => x > 0)))} mi round trip; nearest forecourt is a median ${f1(median(nearestDist))} mi away`);
    P(`      vs simply picking the lowest pump price in range: true cost is better by mean £${f2(mean(saveNaive))} per fill (lowest price is the wrong pick in ${(100 * saveNaive.filter(x => x > 0.005).length / saveNaive.length).toFixed(0)}% of fills)`);
    return { save, fillDays };
  }
  P(`model: the app's own defaults and fallback — ${FILL} L fill, ${MPG} mpg, round trip at straight-line × ${DETOUR}, opening hours ignored; ${fillDays.length} Saturdays ${fillDays[0]}..${fillDays.at(-1)}`);
  run("8-mile radius (app default), homes 0.5–3 mi from a forecourt", 0.5, 3, 8);
  run("8-mile radius, homes 0.2–1.5 mi from a forecourt", 0.2, 1.5, 8);
  run("5-mile radius, homes 0.5–3 mi", 0.5, 3, 5);
  run("15-mile radius, homes 0.5–3 mi", 0.5, 3, 15);
}
