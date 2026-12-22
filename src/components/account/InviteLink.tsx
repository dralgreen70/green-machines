"use client";

import { useEffect, useState } from "react";
import { shareOrigin } from "@/lib/site";

/** A fresh invite: one tap to text or email the link, with the code as a backup. */
export default function InviteLink({ code, expiresAt, swimmer }: { code: string; expiresAt: string; swimmer: string }) {
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);
  // The code sits after #, so it never reaches server logs.
  const url = `${shareOrigin(window.location.origin)}/join#${code}`;

  const copy = () =>
    void navigator.clipboard?.writeText(url).then(
      () => setCopied(true),
      () => undefined
    );
  const share = () =>
    void navigator.share({ title: "LaneReel", text: `Help manage ${swimmer} on LaneReel:`, url }).catch(() => undefined);

  return (
    <div className="w-full text-sm text-slate-300">
      <p>
        Send this link to the swimmer or their parent. It works for one person, until {new Date(expiresAt).toLocaleDateString()}.
      </p>
      <p className="mt-2 break-all rounded-xl bg-slate-950 px-3 py-2 font-mono text-xs text-emerald-200">{url}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {canShare && (
          <button type="button" onClick={share} className="rounded-full bg-emerald-400 px-4 py-2 font-black text-emerald-950 hover:bg-emerald-300">
            Share link
          </button>
        )}
        <button type="button" onClick={copy} className="rounded-full border border-slate-700 px-4 py-2 font-bold hover:border-slate-500">
          {copied ? "Copied" : "Copy link"}
        </button>
        <span className="text-xs text-slate-400">or code {code}</span>
      </div>
    </div>
  );
}
