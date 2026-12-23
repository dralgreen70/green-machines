import Link from "next/link";
import { CHECK_DAYS, SOURCES, type SyncStatus } from "@/lib/sync/status";

// Swims are dated by calendar day, stored at noon UTC.
const swimDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const checkDay = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" });

/** How current a swimmer's times are, and what to do when a meet is missing. */
export default function Freshness({
  latestSwim,
  status,
  canAdd,
  className = "",
}: {
  latestSwim: string | null;
  status: SyncStatus;
  /** Only people who manage the swimmer can add a meet. */
  canAdd: boolean;
  className?: string;
}) {
  return (
    <div className={`text-sm text-slate-400 ${className}`}>
      <p>
        {latestSwim && <>Latest swim <strong className="text-slate-200">{swimDay(latestSwim)}</strong>. </>}
        {status.checkedAt && (
          <>
            Results last checked <strong className={status.late ? "text-amber-200" : "text-slate-200"}>{checkDay(status.checkedAt)}</strong>
            {status.late ? ", which is later than usual. New meets may be missing. " : ". "}
            {status.behind.length > 0 && <>{status.behind.length > 2 ? `${status.behind.length} regions` : status.behind.join(" and ")} couldn&apos;t be checked. </>}
          </>
        )}
        {canAdd && <Link href="/upload" className="font-bold text-emerald-300 underline">Missing a meet? Add it</Link>}
      </p>
      {canAdd && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs underline">Which meets are found automatically?</summary>
          <p className="mt-1 max-w-xl text-xs">
            Meets posted by these regions: {Object.values(SOURCES).join(", ")}. Checked every {CHECK_DAYS}. Results can take a few days to be posted, and
            some meets never are. Add any other meet yourself.
          </p>
        </details>
      )}
    </div>
  );
}
