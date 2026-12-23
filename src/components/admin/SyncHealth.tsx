"use client";

import { useEffect, useState } from "react";
import type { SyncStatus } from "@/lib/sync/status";

/** Is the automatic results check still running? A stopped one is easy to miss. */
export default function SyncHealth() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  useEffect(() => {
    fetch("/api/admin/data")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setStatus(data?.sync ?? null))
      .catch(() => undefined);
  }, []);
  if (!status) return null;
  const day = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const bad = status.late || status.sources.some((s) => s.failing);
  return (
    <section className={`mb-8 rounded-2xl border p-5 ${bad ? "border-red-300 bg-red-50" : "border-gray-200 bg-white"}`}>
      <h2 className="text-xl font-extrabold text-gray-900">Automatic results</h2>
      <ul className="mt-2 space-y-1 text-sm text-gray-700">
        {status.sources.map((s) => (
          <li key={s.id}>
            <strong>{s.label}</strong>: {s.lastGood ? `last checked ${day(s.lastGood)}` : "not checked yet"}
            {s.failing ? ". The latest check failed." : "."}
          </li>
        ))}
      </ul>
      {bad && (
        <p className="mt-2 text-sm font-semibold text-red-800">
          On GitHub, open Actions, then Sync Swim Times. Turn it back on if it says disabled, or press Run workflow to try again.
        </p>
      )}
    </section>
  );
}
