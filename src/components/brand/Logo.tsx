/** The LaneReel mark: a play button riding a lane line. */
export function LogoMark({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="16" fill="#22c55e" />
      <path d="M8 46h48" stroke="#052e16" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 8" />
      <path d="M8 18h48" stroke="#052e16" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 8" />
      <path d="M25 22.5v19a2 2 0 0 0 3 1.7l15.5-9.5a2 2 0 0 0 0-3.4L28 20.8a2 2 0 0 0-3 1.7z" fill="#052e16" />
    </svg>
  );
}

/** "LaneReel" with "Reel" in brand green. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`font-black tracking-tight ${className}`}>
      Lane<span className="text-emerald-400">Reel</span>
    </span>
  );
}
