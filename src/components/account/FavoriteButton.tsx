"use client";

import { useState } from "react";

/** Follow or unfollow a swimmer in one tap. */
export default function FavoriteButton({
  swimmerId,
  favorite,
  onChange,
}: {
  swimmerId: number;
  favorite: boolean;
  onChange?: () => void;
}) {
  const [on, setOn] = useState(favorite);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const toggle = async () => {
    setBusy(true);
    setError("");
    const res = await fetch("/api/account/favorites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ swimmerId, favorite: !on }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok) {
      setError(data.error ?? "That didn't work. Try again.");
      return;
    }
    setOn(!on);
    onChange?.();
  };

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        aria-pressed={on}
        disabled={busy}
        onClick={() => void toggle()}
        className={`rounded-full px-5 py-2.5 font-black disabled:opacity-60 ${
          on ? "border border-emerald-400 text-emerald-200 hover:bg-emerald-400/10" : "bg-emerald-400 text-emerald-950 hover:bg-emerald-300"
        }`}
      >
        {on ? "★ Favorited" : "☆ Favorite"}
      </button>
      {error && <span role="alert" className="text-xs font-semibold text-rose-300">{error}</span>}
    </span>
  );
}
