# LaneReel

The races a camera can't film: 3D replays that put swims from different days, meets and states in one pool, plus meet recaps and highlight reels for swim families. Started as The Green Machines, a family swim-times site (now at `/swimmers`).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Database changes

The production Postgres database was created with `prisma db push`, so it has no
Prisma migration history and `prisma migrate deploy` will refuse to run against it.
Apply files in `prisma/migrations/` by running their SQL directly, for example:

```bash
psql "$DATABASE_URL" -f prisma/migrations/20261218120000_race_studio_v2/migration.sql
```

That migration is idempotent (`IF NOT EXISTS`). Run it before the next weekly sync:
the sync reads every `Swimmer` column and fails until the new columns exist.

## Accounts: favorites and managers

Anyone 13 or older can sign up at `/signin`. The birth month is checked and not
stored; younger swimmers use a parent's account.

- **Favorite**: any signed-in person can search by first name, follow a swimmer
  and open their profile (`/swimmers/[id]`), shown as "Avery T.". No approval.
- **Invites**: `/invite` is a plain sign-up link for anyone. `/follow/[id]` is for a
  swimmer's friends (sign up, own profile, follow) and `/follow/[id]?for=family` for
  family (follow only). All three are reusable and give no control. A manager link
  (`/join#code`) is for one person and does.
- **Manage**: for the swimmer or their parent. Typing the full name of a swimmer
  nobody manages connects them right away. After that, a current manager approves
  requests or shares a single-use link (`/join#LR-XXXX-XXXX`, valid 14 days). Managers
  can add times, see the full name, and hide the profile from everyone else.
- `ADMIN_EMAILS` (comma-separated, set in Vercel) can settle disputes.
- Race Studio, shared race links and individual recap links need no account.

After a release that adds tables, run **Actions > Apply database updates** on
GitHub. It applies every file in `prisma/migrations/`, which are all safe to run
again. Until then the site says the feature isn't switched on yet.

The homepage links straight to three ready-made races with made-up swimmers: `/race?demo=past-self`,
`/race?demo=together` and `/race?demo=next-cut`.

## Racing the past and chasing cuts

Race Studio has two presets under the pool. **Race past self** puts up to four
best times of one event side by side ("Oct 2024", "Jun 2025", "Current PB"),
chosen in `src/lib/race/progression.ts`. **Next cut ghost** adds the next faster
USA Swimming motivational time as a gold line, from the 2024-2028 tables in
`src/lib/standards/motivational.ts` (18 and under, individual events). When
USA Swimming publishes new tables, replace that file and `npm test` checks every row.

Managers can turn on time cuts for a swimmer at `/account` (girls or boys, birth
month and year) so the right table is picked for them. That lives in `SwimmerCuts`,
is sent only to the people who manage the swimmer, and never goes in a share link.

## Splits, cuts, seasons and meet days

- **Where the time went** (`src/lib/race/breakdown.ts`) compares two swims split by split on
  profiles and recaps. Splits that don't add up to the finish are ignored.
- **Cut Check** (`/swimmers/[id]/cuts`) shows every event's level and next cut. For people who
  manage the swimmer it fills in the age group and previews the next one.
- **Season recap** (`/recap/[id]/season/2026`) covers September to August. Like meet recaps it
  opens from a link; new cuts are listed only for people who manage the swimmer.
- **Meet day** (`/recap/together/[meet]`) puts everyone you manage or follow at one meet on a
  page with a joint reel. It's built from your own list, so its link shows others nothing of yours.

## Email

Password resets, requests to manage a swimmer, and approvals are emailed through
[Resend](https://resend.com). Set `RESEND_API_KEY` and `EMAIL_FROM` in Vercel and
apply the database updates; `/admin` shows the status and sends a test. Each account
gets at most 4 emails of a kind per day. Without the settings nothing is sent, and
the admin can still make reset links by hand.

### New PB emails

When a results check or a parent adds a swim that beats an old best, it queues a note (`PbRecap`)
for everyone who manages or follows that swimmer. A daily Vercel job
(`/api/cron/pb-recaps`, in `vercel.json`) sends each person one email with all of
theirs, each with a New PB vs. Old PB race link.

- **Off until you turn it on.** Look at the email and send yourself a test at `/admin`,
  then set `PB_RECAP_EMAILS=on` and `CRON_SECRET` (any long random text) in Vercel and redeploy.
- The same PB is never emailed twice: the database allows one row per account, swimmer,
  event and time. Notes older than 14 days, and swims older than 30, are never sent.
- People can turn them off at `/account` or with the link in the email, no sign-in needed.
- Followers never see how far a swimmer is from a cut; only the people who manage them do.

## Keeping times current

GitHub runs `npm run sync` every Monday and Thursday morning (Pacific time). It reads
public meet results for swimmers on the roster from the regions in `scripts/lsc/registry.ts`:
Pacific, North Texas, Southern California, Potomac Valley, North Carolina, Ohio and
Metropolitan (New York). Details are in `docs/lsc-sync.md`.

- One region failing doesn't stop the others. It's a warning on the GitHub run and shows at `/admin`.
- Files already read are skipped, except ones from the last two weeks, since results get
  corrected. A new swimmer, or a changed team or birth month, gets a full read of the past year.
- A name isn't enough. A result is imported when the team and age fit what the family
  entered at `/account`. If they don't, it's held there as "Is this Avery?". Two or more
  years off is left out. With no team entered, the first one found is remembered.
- Profiles show the latest swim and when results were last checked. `/admin` turns red
  if checks stop. (GitHub switches off scheduled jobs in public repos after 60 quiet days.)
- Any other region needs its own reader, or parents add the meet at `/upload`.
- Data isn't taken from USA Swimming's site: its terms require an API license for that.

Try it on the live sites without writing anything: run **Sync Swim Times** on GitHub with
"Look, but write nothing" ticked, or with a number to test only each region's latest
meets. The same from a terminal, with no database:

```bash
npx tsx scripts/sync-lsc.ts --dry-run --swimmers "First Last" --source OH,PV
npx tsx scripts/sync-lsc.ts --probe 2
```

## Adding times

`parseAnyTimes` in `src/lib/race/importTimes.ts` reads whatever people have: Hy-Tek
`.hy3`/`.sd3`/`.cl2` and Meet Manager text, a CSV or sheet with headings, or times
copied from SwimCloud, Meet Mobile or a spreadsheet. `checkSwim` flags each row
(impossible times, no date, a guessed course). Race Studio's **Add times** panel shows
the result to race or to save to a swimmer you manage; `/upload` uses the same reader.
Everything is read in the browser. If a site changes its layout, add a sample of the
new one to `importTimes.test.ts` first.

## Parent uploads

Families add a meet at `/upload` by dropping in the results file the meet
sends out: a Hy-Tek `.zip`, `.hy3`, `.cl2`/`.sd3`, a Meet Manager PDF or text, or a CSV.
Zips are judged by what's inside, so entry and event files are turned away with a reason.

- Set `UPLOAD_CODE` in Vercel and share it with families. Until it is set,
  the admin password works as the code. A browser stays signed in 30 days.
- The file is read in the browser. Only swims of swimmers already on the
  roster are sent to the server; everyone else in the file stays on the device.
- Swims we already have are skipped, even when the file names the meet
  differently from USA Swimming (same event, same time, within a day).
  Uploaded splits are added to synced swims that have none.
- When the weekly sync later finds an uploaded swim, it keeps that row and
  switches it to USA Swimming's official meet name.
- **Meet Mobile screenshots** are read by Claude through the Anthropic API
  (`ANTHROPIC_API_KEY`, marked Sensitive in Vercel). The pictures are shrunk
  in the browser, sent to `/api/uploads/screenshot`, and turned into the same
  preview as a file; nothing is saved until the parent confirms. Each read
  costs a few cents of prepaid API credit. Without a key, or with no credit
  left, the button says so and the results file still works. Set
  `SCREENSHOT_MODEL` to use a different model (default `claude-opus-5-5`).
- Login cookies are signed (`SESSION_SECRET`, or a key derived from
  `ADMIN_PASSWORD`). Changing the admin password signs everyone out.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
