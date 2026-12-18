# LaneReel

Every swim, replayed: broadcast-style race replays, meet recaps and highlight reels for swim families. Started as The Green Machines, a family swim-times site (now at `/swimmers`).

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

## Family accounts

Parents sign up at `/signin` with an email and password, and each account sees
and manages only its own swimmers: the recap list, the upload roster and uploads
are all limited to them. A second parent joins with a single-use invite code
(`LR-XXXX-XXXX`, valid 14 days) made on `/account`.

- Apply the tables first (idempotent, safe to run twice):

  ```bash
  psql "$DATABASE_URL" -f prisma/migrations/20261219120000_family_accounts/migration.sql
  ```

  Until then `/account` says accounts aren't switched on yet; nothing else breaks.
- Set `ADMIN_EMAILS` (comma-separated) in Vercel. Those accounts can claim swimmers
  that no parent manages yet, which is how existing swimmers get their first parent.
- The admin sign-in and the family `UPLOAD_CODE` still see every swimmer while
  families move over.

## Weekly results sync

`npm run sync` reads public 2026+ meet results for roster swimmers: Hy-Tek
zips from [Pacific Swimming](https://www.pacswim.org/swim-meet-results) and
result PDFs from [North Texas Swimming](https://www.ntswim.org/). Swims we
already have are skipped, and splits are added when the new file has them
and the stored swim does not. See `docs/lsc-sync.md`.

`npm run sync:usas` is the old USA Swimming Data Hub scraper. That search now
requires a login, so the weekly GitHub Action does not run it.

Check a live pull without a database:

```bash
npx tsx scripts/sync-lsc.ts --dry-run --swimmers "Madyson Green,Lilly Green,Sydney Steiger"
```

## Parent uploads

Families add a meet at `/upload` by dropping in the results file the meet
sends out: a Hy-Tek `.zip`, `.hy3`, `.cl2`/`.sd3`, Meet Manager text, or a CSV.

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
