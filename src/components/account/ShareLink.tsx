"use client";

import { useEffect, useState } from "react";
import { shareOrigin } from "@/lib/site";

/** Share or copy a LaneReel link. Phones get their own share sheet, for texts and group chats. */
export default function ShareLink({
  path,
  text,
  label = "Share link",
  strong = true,
}: {
  path: string;
  /** Goes with the link in the message. */
  text: string;
  label?: string;
  strong?: boolean;
}) {
  const [canShare, setCanShare] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState("");
  useEffect(() => setCanShare(typeof navigator.share === "function"), []);

  const go = async () => {
    const url = `${shareOrigin(window.location.origin)}${path}`;
    if (canShare) {
      try {
        await navigator.share({ text, url });
        return;
      } catch (error) {
        // Closing the share sheet isn't a failure.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setShown(url);
    }
  };

  return (
    <span className="inline-flex max-w-full flex-col items-start gap-1">
      <button
        type="button"
        onClick={() => void go()}
        className={`rounded-full px-5 py-2.5 font-black ${
          strong ? "bg-emerald-400 text-emerald-950 hover:bg-emerald-300" : "border border-slate-700 text-slate-100 hover:border-slate-500"
        }`}
      >
        {copied ? "Link copied" : label}
      </button>
      {shown && <span className="break-all font-mono text-xs text-emerald-200">{shown}</span>}
    </span>
  );
}
