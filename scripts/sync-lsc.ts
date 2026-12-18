/**
 * Weekly public-results sync. See scripts/lsc/sync-lsc.ts and docs/lsc-sync.md.
 * The USA Swimming Data Hub scraper remains available as `npm run sync:usas`.
 */
import { runLscSync } from "./lsc/sync-lsc";

runLscSync(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
);
