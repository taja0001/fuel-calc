# Plan: doing something with the price history

> **⚠ Partly superseded, 2026-07-30.** This plan assumes change times must be inferred
> by diffing hourly snapshots — which is why it treats sampling gaps as fatal, calls
> hour-of-day analysis impossible, and sets a September revisit date. Commit `0d844e0`
> then captured `pu` (`price_last_updated`), which gives the exact minute each price
> moved straight from the feed. Gaps no longer matter, hour-of-day is answerable now,
> and the timeline is earlier than stated below. Rewriting this is item 6 in
> [backlog.md](backlog.md). Everything about **what to publish** and **where to compute
> it** still holds.
>
> **Update 2026-08-22: the build order in §8 is complete.** §3a (index + chart)
> shipped 21 Aug; §3b's per-station scalars shipped 22 Aug as `hist` per grade —
> `[delta, pence-above-week-low]`, the low reconstructable as `price - over` —
> computed on the Pi by `scripts/history.mjs` from a rolling state file that
> rebuilds itself from the archive (`--rebuild` doubles as the §8-step-5 recovery
> path), with the validator extended per step 6. `h` (days held) was dropped as
> redundant: `pu` already publishes it. What remains of this plan is §7 — the
> offline analysis — which still waits on a falling market.
>
> **Update 2026-12-18: §7 has been run.** The falling market arrived (unleaded peaked
> at 174.9p on 4 Oct and was 148.2p by 18 Dec), so the archive finally held a full
> cycle. The findings are in §7a; the scripts are `scripts/analysis/extract.mjs` and
> `analyse.mjs`. The one question the archive could not answer alone — whether pump
> prices lagged *wholesale* costs on the way down — was taken up the same day with
> outside price data (`wholesale.mjs`, §7a item 1b): yes for petrol, by about two
> weeks more than on the way up; inconclusive for diesel.

Every hour the Pi commits `data/prices.json` only when a price actually changed. That
makes the git history an accidental archive of every price move on ~8,000 UK
forecourts. This is the plan for using it.

**Status: waiting for data.** Written 2026-07-29, when the archive held 43 snapshots
over 5.5 days (only ~2.2 of them unbroken). That was too short and covered a single
monotonically rising market, so nothing here is built yet. Revisit around **September
2026**. Nothing in this document needs doing before then.

---

## 1. What the first look found

From 43 snapshots, 1.1M price observations:

- The national average unleaded rose **158.29p → 159.39p** across 42 consecutive
  snapshots and **never fell once**.
- At station level, excluding gap-spanning transitions and bad records: **4,338 rises
  against 146 falls**. Rises arrived in median +1.0p steps, the rare falls in −2.0p.
- **62%** of forecourts changed price at least once in 5.5 days; median one change;
  busiest changed 37 times.
- Supermarkets sat **4–6p** below the oil brands, on samples large enough to trust
  (Tesco/Morrisons/Sainsbury's ~156.9p across 1,165 sites; Shell 162.9p across 906).

The rise/fall asymmetry is the interesting one — but two days of a rising market is a
measurement, not a law. It needs a falling market before it means anything.

## 2. What is not derivable yet, and why

**Hour-of-day.** A first pass showed a huge 09:00 spike. That was an artefact: any
change first *seen* at 09:54 could have happened anywhere in the preceding 11.9-hour
gap, so a gap's end absorbs everything before it. Needs the feed running unbroken.

**Day-of-week.** Needs weeks. Four weeks gives four samples per weekday, which is the
minimum worth plotting.

**Anything seasonal.** Needs months.

## 3. What to publish

Three artifacts. Sizes measured against the real 7,971-station file, gzipped as served:

| Artifact | Cost | Unlocks |
|---|---|---|
| National + per-brand daily index, **a full year** | **2 KB** | Trend chart on the site |
| Three derived scalars inline in `prices.json` | **+18 KB (+6%)** | Per-station badges |
| Full archive | already in git | Offline analysis |

### 3a. The index — do this one first

`data/index.json`, one row per day, appended once daily. A full year of national plus
twelve brands is **2 KB gzipped**. Effectively free, changes once a day so it barely
adds to commit churn, and it's enough for a trend chart on the site.

```json
{"days":[{"d":"2026-09-01","E10":158.3,"B7":166.1,"E5":171.0,
          "brands":{"BP":160.9,"Tesco":156.9}}]}
```

### 3b. The per-station scalars

Three numbers per station, inline in `prices.json` — no second request:

- `d1` — change versus 24 hours ago, in pence
- `w7` — lowest price seen here in the last 7 days
- `h` — days held at the current price

Measured cost: **275 KB → 293 KB gzipped, +6%.** A separate 7-day window file gzips to
~22 KB, which is about the same, so inline wins on having no extra request.

This is what powers the feature worth building:

> **↑ up 2p since Monday** · held at 156.9p for 3 days · *cheapest here this week: 154.9p*

Today the app answers "where is cheapest **now**". With these it can answer **"is now
a good time?"** — the natural extension of the true-cost idea, and nobody else does it.

## 4. Where the computation goes

**On the Pi, not in the browser, and not from git history at read time.** Extracting 43
commits took ~40 seconds of shelling out to `git show`. A year is 8,760 commits.

Keep a rolling state file at `~/fuel/history-state.json`, outside the repo:

- Holds the last 7 days of per-station daily closes plus the running index.
- Updated each run, before `prices.json` is written.
- **Not** in git, so it doesn't double the hourly commit churn.
- Rebuildable from the git archive if the Pi is ever reimaged — write
  `scripts/rebuild-history.mjs` for that, and treat it as the recovery path.

## 5. The station-identity problem

**Read this before writing the rollup.** On 2026-07-29 the 64-character `node_id` was
dropped from the published file to halve the download — it was 575 KB of the 2.3 MB and
the app never read it. Consequences:

- **Pi-side rollup is fine.** The fetcher still has `node_id` from the API and uses it
  for the stable sort, so keep the state file keyed on it.
- **Reconstructing history from published files alone is fragile after that date.**
  You'd have to key on `postcode + name`, and names drift in the feed.

If durable identity from the published file matters, publish a short stable id — the
first 8 hex characters of `node_id` costs **+13% over the wire** in total alongside the
scalars. Judgement call; the Pi-side route avoids needing it at all.

## 6. Retroactive cleaning

The fetcher only started rejecting malformed records on 2026-07-29, so **the archive
before that date is dirty**. Any analysis must apply the same filters:

- Prices outside 50–400p per litre. About 11 transitions in the current archive are
  pounds/pence artefacts — `173.9p → 1.739p` and similar — which would otherwise read
  as enormous price crashes.
- Coordinates outside the UK bounding box.
- Exclude the 2026-07-24 snapshot entirely: it holds 8 stations of sample data.

Known gaps and whether they were faults are recorded outside the repo. The 11.9-hour
gap on 28–29 July was a deliberate unplug, not an outage.

## 7. Analysis worth doing offline

Not shipped to the site — run locally against the archive:

1. **Rockets and feathers, properly.** Does the 30:1 asymmetry hold across a full
   cycle including a falling market? This is the finding with genuine public interest.
2. **Who moves first.** Cross-correlate brand price changes at lag. Do supermarkets
   lead and the oil brands follow, or the reverse? Needs weeks.
3. **Day-of-week and hour-of-day**, once the feed has run unbroken for a month.
4. **Regional spread.** Cheapest and dearest regions over time; is Northern Ireland
   persistently different?
5. **Backtest the app's own advice.** Given a fill every N days, how much would
   following the true-cost ranking actually have saved against filling up at the
   nearest forecourt? That's the number that justifies the whole project.

## 7a. What the analysis found (2026-12-18)

**The data.** 1 Aug – 18 Dec 2026: 3,014 hourly snapshots over 135 days (10–15 Nov are
missing — the Pi was offline), 405,825 price changes in unleaded (E10) and diesel (B7)
across about 7,900 forecourts. Change times come from the feed's own `pu` stamp, which
checks out: 99.8% of changes seen between two hourly snapshots were stamped inside that
hour. Unleaded went 160.6p → 174.9p (4 Oct) → 148.2p; diesel 179.9p → 200.0p → 181.0p.

**1. Rockets and feathers — the 30:1 was the market, not a law.** In the rising phase
(31 Aug – 4 Oct) unleaded rises outnumbered falls 15 to 1; in the falling phase falls
outnumbered rises 18 to 1 (diesel: 17:1 and 13:1). The steps are the same size both
ways — unleaded median 1.0p, mean 1.84p up against 1.81p down — and so is the top
speed: +5.2p in the fastest week up, −5.3p in the fastest week down. What differs is
the timing at the turn. 89% of forecourts had raised within a week of 31 Aug; after
the peak only 29% had cut within a week, 50% within two and 81% within four. But the
national average itself only came off 0.2p in that first week and 2.7p in four, so
this is forecourts following a market that eased slowly, not proof they dragged their
feet. Telling those apart needs the wholesale price and the duty changes, neither of
which is in the archive — see 1b.

**1b. Against wholesale — a lag both ways, about two weeks longer on the way down.**
Tax first: duty and VAT did not change in the window. The 1p duty rise planned for
1 September 2026 had been postponed, and the government's weekly road fuel prices file
shows 52.95p and 20% in every week from July to mid-December, so the September surge
was all market. (That file's pump prices also agree with the archive's national
average to within 0.4p on average.) UK wholesale prices are licensed data, so the
stand-ins are US spot petrol and diesel (New York Harbor, with the Gulf Coast as a
second opinion) and Brent crude, converted to pence per litre at the day's exchange
rate; the pump price is taken net of VAT and duty.

Petrol at the pump matched a wholesale *rise* of a given size about 25 days later, and
a wholesale *fall* of the same size about 37–40 days later. Both US markets agree (New
York: 26 and 25 days for the first 2p and 5p up, 32 to 42 days across 2p to 20p down;
Gulf Coast: 23 to 28 up, 36 to 49 down), and crude points the same way with a smaller
gap (about 13 days up, 16 to 29 down). At the rate wholesale was falling in October
and early November (0.4–0.5p a day), two extra weeks is roughly 6p a litre before
VAT, 7p at the pump, for those weeks. The pass-through itself was not kept: the pump
passed on 11.5p of a 13.7p wholesale rise and, by mid-December, 21.3p of a 27.6p fall
— and it was still falling about 2.7p a week net with wholesale flat for three weeks,
so it looked on course to complete. Slower, then, not incomplete.

Two cautions. The *level* of the gap between the pump price and a stand-in is not a
margin: it swung between 5p and 22p in July alone, before this cycle began, so no
pence-per-litre "overcharge" is read off it — only timings, which do not depend on the
level. And **diesel is inconclusive**: the two US markets disagree by a month on when
diesel peaked, and by mid-December the pump had passed on only 14.6p of a 37p fall in
the stand-in, which is either a long lag or a US price that had parted company with
Europe. One cycle, one rise and one fall: indicative, not a law.

**2. Who moves first — oil brands up, supermarkets down.** On the way up the oil
brands led: Shell was half-way through its rise on 7 Sep, BP and Texaco on the 9th,
Esso and Jet on the 10th, Asda and Sainsbury's on the 11th, Morrisons on the 12th,
Tesco on the 14th. On the way down the supermarkets cut first: Sainsbury's was 2p off
its peak by 13 Oct, Morrisons by 21 Oct, Asda by 26 Oct, Esso, BP and Jet by the 27th,
Tesco by the 29th, Shell last on the 30th. Shell also peaked a week after everyone
else (11 Oct) and was last to the half-way point of the fall. Day to day the two
groups move together (same-day correlation 0.93, no lead either way at one day), and
the supermarket discount held at 3.0–3.5p through the whole cycle.

**3. Day and hour — weekdays, and two bulk-repricing hours.** Mondays to Fridays each
see 15–20% of the week's changes, Saturdays 8–9%, Sundays 5–6%. By hour, 15:00 and
23:00 stand out (12% and 11% of all changes) and both are chains repricing in bulk:
Tesco makes 26% of its changes in the 15:00 hour and Esso 21%; Morrisons makes 32% of
its changes in the 23:00 hour and Esso 26%. Almost nothing moves between midnight and
05:00. **There is no cheap day of the week**: by weekday the national average sits
within 0.04p of its own seven-day mean.

**4. Regions — Northern Ireland is persistently cheaper.** Unleaded there averaged
6.4–10.0p below England in every month (diesel 6.2–11.2p), and the gap widened as
prices fell. Scotland runs about 1p above England, Wales 1–2p below, London 0.6–2.0p
above the rest of England. Motorway services charge 17–21p more. Across postcode areas
with 20 or more forecourts the spread is 16.4p (last 30 days): cheapest BT 144.6p, BL
150.5p, WF 150.6p, NE 150.7p; dearest PA 161.0p, SW 160.2p, W 158.5p, SG 158.4p. The
ranking persists (rank correlation 0.65 between August and the last 30 days). Nations
are assigned by postcode area, so border areas are approximate.

**5. The backtest — about £1.46 a fill.** 3,000 synthetic homes placed 0.5–3 miles
from a forecourt, one fill on each of 19 Saturdays, the app's defaults (37.5 L, 46 mpg,
8-mile radius) and its own fallback distance rule (straight line × 1.3). Against always
using the nearest forecourt, the true-cost pick saved a mean £1.46 a fill (median
£1.02; one fill in ten saved £3.58 or more). The nearest forecourt was already the
best pick in 23% of fills. At a fill a week that is £76 a year (median home £62, one
home in four £110 or more); at a fill a fortnight, about £38. Against simply taking
the lowest pump price in range, true cost is worth £0.37 a fill at 8 miles and £1.21
at 15, where the lowest price is the wrong pick 65% of the time. Caveats: the homes
are synthetic, the distances are not road distances, opening hours are ignored, and
motorway services are excluded.

## 8. Build order, when the time comes

1. `data/index.json` and the daily append. Smallest, cheapest, unlocks a chart.
2. A trend chart on the site reading it.
3. The rolling state file on the Pi.
4. `d1` / `w7` / `h` into `prices.json`, and the badges in the UI.
5. `scripts/rebuild-history.mjs` as the recovery path.
6. Extend `scripts/validate-prices.mjs` to sanity-check the new fields.

## 9. Risks

- **Git growth.** Currently 3.3 MB of `.git` for 85 commits — delta compression is
  handling the 1.2 MB file well. Keep an eye on it, and keep the state file out of git.
- **A "prices are rising" banner would fire almost permanently** on the evidence so
  far. It needs a threshold, or it becomes wallpaper and gets ignored.
- **Survivorship.** Stations enter and leave the feed. A station absent for a day is
  not a price change; don't let gaps in a station's series read as movement.
