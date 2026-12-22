"use client";

import ShareLink from "./ShareLink";

/** A fresh one-person invite to help manage a swimmer, with the code as a backup. */
export default function InviteLink({ code, expiresAt, swimmer }: { code: string; expiresAt: string; swimmer: string }) {
  return (
    <div className="w-full text-sm text-slate-300">
      <p>For the swimmer or their parent. It works for one person, until {new Date(expiresAt).toLocaleDateString()}.</p>
      <p className="mt-1 font-semibold text-amber-200">
        Don&apos;t post this in a group chat. Whoever opens it first can add times and hide the profile.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {/* The code sits after #, so it never reaches server logs. */}
        <ShareLink path={`/join#${code}`} text={`Help manage ${swimmer} on LaneReel:`} label="Send manager link" strong={false} />
        <span className="text-xs text-slate-400">or code {code}</span>
      </div>
    </div>
  );
}
