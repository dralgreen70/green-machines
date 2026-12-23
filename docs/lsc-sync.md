# LSC results sync

`npm run sync` (and `.github/workflows/sync-times.yml`) imports individual swims for roster swimmers from public LSC result files. It replaced a USA Swimming Data Hub scraper, since removed: that site needs a login, and its terms require an API license to collect data.

Dry-run parses the live sites and prints the summary without a database:

```bash
npx tsx scripts/sync-lsc.ts --dry-run --swimmers "First Last,First Last"
npx tsx scripts/sync-lsc.ts --since 2026-03-01 --source pacific
```

`--since` defaults to a year back. `SyncFile` remembers which files were read, so a normal check only downloads new files and those from the last two weeks (`scripts/lsc/state.ts`). The job exits non-zero if a source cannot fetch its meet list, or if every result file for a source fails.

## Pacific Swimming

`scripts/lsc/pacswim.ts` reads `https://www.pacswim.org/swim-meet-results?year=YYYY`. Each meet row has a date, a course, a name, and zero or more result links. The sync downloads the Hy-Tek `.zip` (the revised zip when the cell has more than one) and parses it with the shared reader in `src/lib/race/hytek.ts`. `.hy3` is preferred over `.cl2`/`.sd3` because it carries the full meet name, the swim date, and cumulative splits.

Meet Manager writes times of a minute or more as total seconds (`348.24` = 5:48.24) and marks DQ as `YQ` on the result line. A DQ is not imported, and its splits are not attached to the previous swim.

## North Texas Swimming

`scripts/lsc/ntswim.ts` reads the public Commit Swimming feed for team `RdRAh8pEzeuEbkhzi`:

- `https://utility.commitswimming.com/website-data-2a` for the "PDF Results" field id
- `https://utility.commitswimming.com/website-meets-range` in three-month windows (the API rejects a range of five months or more)

The PDF is a Meet Manager report. `scripts/lsc/pdf-results.ts` places each text run by its x/y, splits two-column pages, and reads `place  Last, First  age  TEAM  time`, plus the interval-split lines under it. Relay events, DQ/NS, and exhibition (`X`) times are skipped. The PDF usually has no per-swim date, so the swim is dated on the meet's start day and the meet end is kept for dedupe.

## Matching

`scripts/lsc/matcher.ts` finds candidates by last name plus first name (or another first name the family entered, in `SwimmerSource.aliases`). `identify` then decides from the team code and age on the result line whether it is `ours`, `no` (two or more years off), or `ask`. An `ask` is saved as `HeldMatch` and shown to the family at `/account`; yes adds the team and the next check reads every file again. Unattached swims count as no team. When no team is known and every result is from one team, that team is remembered; with two or more, all of them are held. If two roster swimmers tie, neither is imported. The log prints first name and last initial only.

## Dedupe

`scripts/lsc/dedupe.ts` uses `sameSwim` from the upload planner: same event (`100 FR SCY`), same time within 0.005s, and a date within one day. A PDF-dated swim also matches a stored swim on any day from the meet start through the meet end, so an upload from session 3 is not inserted again when the PDF only knows the meet's first day. Re-running is a no-op for those rows.

Missing `SwimSplit` rows are inserted when the new file has splits and the stored swim has none. Existing splits are left in place. A different time in the same event, meet, and day (a prelim stored earlier, then the final) is inserted as its own swim: both are real swims, and a stored time is never overwritten, so a best time can't silently disappear. Prelims and finals in one file collapse to the final before anything is written. There is no schema change.

## Adding an LSC

1. Add a module next to `pacswim.ts` / `ntswim.ts` that returns `LscSwim` rows (canonical event name, `YYYY-MM-DD`, course, optional splits).
2. Reuse `parseHyTek` for Hy-Tek or SDIF files, and `swimsFromResultLines` for Meet Manager text. Do not add a second time parser.
3. Register it in the `jobs` list in `scripts/lsc/sync-lsc.ts`.
4. Add a fixture test for discovery and for one result with splits. Point `--source` at it only after the list fetch is safe to fail the run when it breaks.

## Known limits

- A meet that is not posted (Pacific club block parties, a North Texas meet with no PDF yet) cannot be synced. Parents can still drop the file on `/upload`.
- PDF text that is a scan, or a layout that is not Meet Manager's place/name/age/team/time line, yields no swims for that file and is logged. Splits that do not add up to the finish are dropped; the time is kept.
- Two rounds on different days in a Hy-Tek file can both be stored. The PDF path keeps one round per event because the file has a single meet date.
- The USA Swimming id is not required and is not written. Matching is by name, team and age.
