// scripts/analysis/wholesale.mjs — did pump prices lag wholesale more on the way down
// than on the way up? The one question the price archive cannot answer by itself.
// Copyright (c) 2026 the owner of whichpump.co.uk. All rights reserved — see LICENSE.
//
//   node scripts/analysis/wholesale.mjs /tmp/fuel-archive /tmp/fuel-wholesale
//
// argv[2] is the folder extract.mjs wrote. argv[3] holds the outside data, fetched by
// hand (nothing here goes to the network):
//
//   for id in DCOILBRENTEU DEXUSUK DGASNYH DDFUELNYH DGASUSGULF DDFUELUSGULF; do
//     curl -sL -o $id.csv "https://fred.stlouisfed.org/graph/fredgraph.csv?id=$id&cosd=2026-07-01"
//   done
//   # and "Weekly road fuel prices (CSV) 2018 to ..." from
//   # https://www.gov.uk/government/statistics/weekly-road-fuel-prices, saved as
//   # weekly_road_fuel.csv — optional; it supplies the duty and VAT check.
//
// WHAT "WHOLESALE" MEANS HERE, AND ITS LIMIT. UK forecourts buy refined petrol and
// diesel priced off north-west European benchmarks that are licensed data. The free
// stand-ins used are US spot prices (New York Harbor, with the Gulf Coast as a second
// opinion) and Brent crude, all converted to pence per litre at the day's exchange
// rate. Petrol trades freely across the Atlantic, so the petrol stand-in should track
// Europe closely; diesel is less certain. Treat the timings as solid and the pence
// figures as indicative. Duty and VAT are taken out of the pump price first.
import { readFileSync, existsSync } from "node:fs";
const [D, W] = process.argv.slice(2);
if (!D || !W) { console.error("usage: node wholesale.mjs <archive-dir> <wholesale-dir>"); process.exit(1); }

const DUTY = 52.95, VAT = 1.2;      // pence per litre and multiplier, constant Jul–Dec 2026 (checked below)
const L_PER_BBL = 158.987, L_PER_USGAL = 3.78541;
const P = (...a) => console.log(...a);
const f1 = x => Number.isFinite(x) ? x.toFixed(1) : "  -";
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

// ── pump prices: the archive's national daily average, net of VAT and duty
const closes = JSON.parse(readFileSync(`${D}/closes.json`));
const natAvg = g => new Map(closes.days.map((d, i) => { let s = 0, n = 0; for (const r of closes[g]) if (r[i] != null) { s += r[i]; n++; } return [d, s / n]; }));
const gross = { petrol: natAvg("E10"), diesel: natAvg("B7") };
const net = Object.fromEntries(Object.entries(gross).map(([k, m]) => [k, new Map([...m].map(([d, v]) => [d, v / VAT - DUTY]))]));
const FIRST = closes.days[0];

// ── outside series, forward-filled over weekends and holidays
const fred = id => { const m = new Map(); for (const l of readFileSync(`${W}/${id}.csv`, "utf8").trim().split("\n").slice(1)) { const [d, v] = l.split(","); const x = Number(v); if (v && Number.isFinite(x)) m.set(d, x); } return m; };
const raw = { brent: fred("DCOILBRENTEU"), fx: fred("DEXUSUK"), petrolNY: fred("DGASNYH"), dieselNY: fred("DDFUELNYH"), petrolGC: fred("DGASUSGULF"), dieselGC: fred("DDFUELUSGULF") };
const LAST = [raw.brent, raw.petrolNY, raw.dieselNY].map(m => [...m.keys()].at(-1)).sort()[0];   // last day every commodity has
const fill = m => { const out = new Map(); let last = null; for (let d = addDays(FIRST, -40); d <= LAST; d = addDays(d, 1)) { if (m.has(d)) last = m.get(d); if (last !== null) out.set(d, last); } return out; };
const S = Object.fromEntries(Object.entries(raw).map(([k, m]) => [k, fill(m)]));
const ppl = (k, d) => S[k].get(d) / (k === "brent" ? L_PER_BBL : L_PER_USGAL) / S.fx.get(d) * 100;
const series = k => { const m = new Map(); for (let d = FIRST; d <= LAST; d = addDays(d, 1)) m.set(d, ppl(k, d)); return m; };
const whole = { petrolNY: series("petrolNY"), petrolGC: series("petrolGC"), dieselNY: series("dieselNY"), dieselGC: series("dieselGC"), brent: series("brent") };
const NAME = { petrolNY: "New York spot petrol", petrolGC: "Gulf Coast spot petrol", dieselNY: "New York spot diesel", dieselGC: "Gulf Coast spot diesel", brent: "Brent crude" };

// 7-day centred mean, over whatever days exist in the window (the archive lacks 11–15 Nov)
const smooth = m => new Map([...m.keys()].map(d => { const w = []; for (let k = -3; k <= 3; k++) { const v = m.get(addDays(d, k)); if (v !== undefined) w.push(v); } return [d, mean(w)]; }));
const extreme = (m, from, to, sign) => { let best = null; for (const [d, v] of m) { if (d < from || d > to) continue; if (!best || sign * v > sign * best[1]) best = [d, v]; } return best; };
const firstCross = (m, from, level, sign) => { for (const [d, v] of m) if (d >= from && sign * v >= sign * level) return d; return null; };

// ── 0. the tax check, and the archive against the official weekly series
P("════ DUTY, VAT AND A CROSS-CHECK ════");
if (existsSync(`${W}/weekly_road_fuel.csv`)) {
  const rows = readFileSync(`${W}/weekly_road_fuel.csv`, "utf8").replace(/^﻿/, "").trim().split("\n").slice(1).map(l => l.split(","))
    .map(c => ({ d: c[0].split("/").reverse().join("-"), ulsp: +c[1], ulsd: +c[2], dutyP: +c[3], dutyD: +c[4], vatP: +c[5], vatD: +c[6] })).filter(r => r.d >= addDays(FIRST, -31) && r.d <= LAST);
  const duties = new Set(rows.flatMap(r => [r.dutyP, r.dutyD])), vats = new Set(rows.flatMap(r => [r.vatP, r.vatD]));
  P(`official weekly file, ${rows[0].d} to ${rows.at(-1).d}: duty ${[...duties].join("/")}p per litre, VAT ${[...vats].join("/")}% — ${duties.size === 1 && vats.size === 1 ? "no change in the window" : "CHANGED in the window: the constants above are wrong"}`);
  const both = rows.filter(r => gross.petrol.has(r.d));
  P(`archive vs official weekly pump price on ${both.length} Mondays: petrol mean gap ${f1(mean(both.map(r => gross.petrol.get(r.d) - r.ulsp)))}p (largest ${f1(Math.max(...both.map(r => Math.abs(gross.petrol.get(r.d) - r.ulsp))))}p), diesel mean gap ${f1(mean(both.map(r => gross.diesel.get(r.d) - r.ulsd)))}p (largest ${f1(Math.max(...both.map(r => Math.abs(gross.diesel.get(r.d) - r.ulsd))))}p)`);
  // How far can the stand-ins be trusted on LEVEL? Their gap to the UK pump price in the
  // weeks before the cycle shows how much it wanders with nothing much happening.
  const wk = (k, d) => (S[k].get(d) ?? NaN) / (k === "brent" ? L_PER_BBL : L_PER_USGAL) / S.fx.get(d) * 100;
  P("official pump price net of tax, minus each stand-in, by week from July (p):");
  P("   " + rows.filter(r => r.d <= addDays(FIRST, 35)).map(r => `${r.d.slice(5)} NY ${f1(r.ulsp / VAT - r.dutyP - wk("petrolNY", r.d))} / Gulf ${f1(r.ulsp / VAT - r.dutyP - wk("petrolGC", r.d))} / Brent ${f1(r.ulsp / VAT - r.dutyP - wk("brent", r.d))}`).join("   "));
} else P("weekly_road_fuel.csv not found — duty assumed constant at", DUTY);

// ── 1. the weekly picture
P("\n════ WEEKLY, PENCE PER LITRE ════");
P("  Monday      | pump petrol  net of tax | NY petrol  Gulf petrol  Brent | spread over NY petrol | pump diesel  net of tax | NY diesel | spread over NY diesel");
for (let d = addDays(FIRST, (8 - new Date(FIRST + "T12:00:00Z").getUTCDay()) % 7); d <= LAST; d = addDays(d, 7)) {
  let e = d; while (!net.petrol.has(e) && e > FIRST) e = addDays(e, -1);
  const c = x => f1(x).padStart(7);
  P(`  ${d}  |     ${c(gross.petrol.get(e))}    ${c(net.petrol.get(e))} |  ${c(whole.petrolNY.get(d))}     ${c(whole.petrolGC.get(d))} ${c(whole.brent.get(d))} |        ${c(net.petrol.get(e) - whole.petrolNY.get(d))}        |     ${c(gross.diesel.get(e))}    ${c(net.diesel.get(e))} |   ${c(whole.dieselNY.get(d))} |        ${c(net.diesel.get(e) - whole.dieselNY.get(d))}${e !== d ? "   (pump as of " + e + ")" : ""}`);
}

// ── 2. timing: trough → peak → trough, wholesale against the pump
P("\n════ TIMING OF THE TURNS (7-day averages) ════");
function turns(m) {
  const s = smooth(m), peak = extreme(s, FIRST, LAST, 1), lowBefore = extreme(s, FIRST, peak[0], -1), lowAfter = extreme(s, peak[0], LAST, -1);
  const halfUp = firstCross(s, lowBefore[0], lowBefore[1] + 0.5 * (peak[1] - lowBefore[1]), 1);
  const halfDown = firstCross(s, peak[0], peak[1] - 0.5 * (peak[1] - lowAfter[1]), -1);
  const off2 = firstCross(s, peak[0], peak[1] - 2, -1);
  const up2 = firstCross(s, lowBefore[0], lowBefore[1] + 2, 1);
  return { lowBefore, peak, lowAfter, halfUp, halfDown, off2, up2, rise: peak[1] - lowBefore[1], fall: peak[1] - lowAfter[1] };
}
const T = {}; for (const [k, m] of Object.entries({ ...whole, pumpPetrol: net.petrol, pumpDiesel: net.diesel })) T[k] = turns(m);
P("  series                   low before     peak            rise | 2p off low | half-way up | 2p off peak | half-way down | fall so far");
for (const [k, label] of [["petrolNY", NAME.petrolNY], ["petrolGC", NAME.petrolGC], ["brent", NAME.brent], ["pumpPetrol", "PUMP petrol, net of tax"], ["dieselNY", NAME.dieselNY], ["dieselGC", NAME.dieselGC], ["pumpDiesel", "PUMP diesel, net of tax"]]) {
  const t = T[k];
  P(`  ${label.padEnd(24)} ${f1(t.lowBefore[1]).padStart(5)} ${t.lowBefore[0].slice(5)}   ${f1(t.peak[1]).padStart(5)} ${t.peak[0].slice(5)}   +${f1(t.rise).padStart(4)}p |   ${t.up2.slice(5)}    |    ${t.halfUp.slice(5)}    |    ${(t.off2 || "  -  ").slice(5)}    |     ${(t.halfDown || "  -  ").slice(5)}     |  -${f1(t.fall)}p`);
}
P("  how many days the pump ran behind each stand-in:");
for (const [pump, ks] of [["pumpPetrol", ["petrolNY", "petrolGC", "brent"]], ["pumpDiesel", ["dieselNY", "dieselGC", "brent"]]]) for (const k of ks) {
  const a = T[k], b = T[pump];
  P(`     ${pump === "pumpPetrol" ? "petrol" : "diesel"} vs ${NAME[k].padEnd(22)}: first 2p off the low ${String(daysBetween(a.up2, b.up2)).padStart(3)} days | half-way up ${String(daysBetween(a.halfUp, b.halfUp)).padStart(3)} days | peak ${String(daysBetween(a.peak[0], b.peak[0])).padStart(3)} days | first 2p off the peak ${String(daysBetween(a.off2, b.off2)).padStart(3)} days | half-way down ${String(daysBetween(a.halfDown, b.halfDown)).padStart(3)} days`);
}

// ── 3. the retailer's spread: pump net of tax minus wholesale
P("\n════ THE SPREAD: pump price net of tax, minus wholesale ════");
const months = [["Aug", "2026-08-01", "2026-08-31"], ["Sep", "2026-09-01", "2026-09-30"], ["Oct", "2026-10-01", "2026-10-31"], ["Nov", "2026-11-01", "2026-11-30"], ["Dec", "2026-12-01", "2026-12-31"]];
for (const [fuel, k] of [["petrol", "petrolNY"], ["petrol", "petrolGC"], ["petrol", "brent"], ["diesel", "dieselNY"], ["diesel", "dieselGC"], ["diesel", "brent"]]) {
  const sp = new Map(); for (const [d, v] of net[fuel]) if (whole[k].has(d)) sp.set(d, v - whole[k].get(d));
  const s = smooth(sp), lo = extreme(s, FIRST, LAST, -1), hi = extreme(s, FIRST, LAST, 1);
  const m = months.map(([n, a, b]) => `${n} ${f1(mean([...sp].filter(([d]) => d >= a && d <= b).map(x => x[1])))}`).join("  ");
  P(`  ${fuel} over ${NAME[k].padEnd(22)}: ${m} | tightest ${f1(lo[1])}p around ${lo[0].slice(5)}, widest ${f1(hi[1])}p around ${hi[0].slice(5)}, latest ${f1([...s.values()].at(-1))}p`);
}

// ── 4. the same question in fixed steps: how long after wholesale had moved Np did the
// pump price (net of tax) move Np? Unlike the half-way dates above, this does not
// depend on how far the pump eventually falls — the fall was still running at the end.
P("\n════ DAYS THE PUMP TOOK TO MATCH A WHOLESALE MOVE OF THE SAME SIZE ════");
for (const [fuel, pumpKey, ks] of [["petrol", "pumpPetrol", ["petrolNY", "petrolGC", "brent"]], ["diesel", "pumpDiesel", ["dieselNY", "dieselGC", "brent"]]]) {
  const ps = smooth(net[fuel]), pt = T[pumpKey];
  for (const k of ks) {
    const ws = smooth(whole[k]), wt = T[k];
    const lag = (n, up) => { const a = up ? firstCross(ws, wt.lowBefore[0], wt.lowBefore[1] + n, 1) : firstCross(ws, wt.peak[0], wt.peak[1] - n, -1); const b = up ? firstCross(ps, pt.lowBefore[0], pt.lowBefore[1] + n, 1) : firstCross(ps, pt.peak[0], pt.peak[1] - n, -1); return a && b ? String(daysBetween(a, b)).padStart(3) : a ? "not yet" : "  -"; };
    P(`  ${fuel} vs ${NAME[k].padEnd(22)}: UP   +2p ${lag(2, 1)}  +5p ${lag(5, 1)}  +10p ${lag(10, 1)}   |  DOWN  -2p ${lag(2, 0)}  -5p ${lag(5, 0)}  -10p ${lag(10, 0)}  -15p ${lag(15, 0)}  -20p ${lag(20, 0)}`);
  }
  P(`  ${fuel}: the pump passed on ${f1(pt.rise)}p of a rise of ${ks.map(k => f1(T[k].rise) + "p (" + NAME[k] + ")").join(", ")}; and so far ${f1(pt.fall)}p of a fall of ${ks.map(k => f1(T[k].fall) + "p").join(", ")}`);
}
// where things stood when the commodity data ends
{
  const end = LAST, ws = smooth(whole.petrolNY), ps = smooth(net.petrol), wd = smooth(whole.dieselNY), pd = smooth(net.diesel);
  const chg = (m, n) => m.get(end) - m.get(addDays(end, -n));
  P(`  last 21 days to ${end}: New York petrol ${chg(ws, 21) >= 0 ? "+" : ""}${f1(chg(ws, 21))}p, pump petrol ${f1(chg(ps, 21))}p net (${f1(chg(ps, 21) * VAT)}p at the pump); New York diesel ${f1(chg(wd, 21))}p, pump diesel ${f1(chg(pd, 21))}p net`);
}
P(`\ncommodity data runs to ${LAST}; pump data ${FIRST} to ${closes.days.at(-1)}.`);
