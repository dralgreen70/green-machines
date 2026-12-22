"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Keeps the code while someone signs in or makes an account in this tab. */
const KEY = "lanereel-invite";

interface Preview {
  displayName: string;
  swimmerId: number;
  signedIn: string | null;
  already: boolean;
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  return { ok: Boolean(res?.ok), data };
}

const primary = "block w-full rounded-full bg-emerald-400 px-5 py-3 text-center font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60";

export default function JoinInvite() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let found = decodeURIComponent(window.location.hash.slice(1));
    try {
      if (found) sessionStorage.setItem(KEY, found);
      else found = sessionStorage.getItem(KEY) ?? "";
    } catch {
      /* storage is off: they can open the link again after signing in */
    }
    if (!found) {
      setError("This link is incomplete. Open the full link you were sent.");
      return;
    }
    setCode(found);
    void post("/api/account/invites/preview", { code: found }).then(({ ok, data }) => {
      if (ok) setInvite(data as Preview);
      else setError(data.error ?? "Couldn't open this invite. Try again.");
    });
  }, []);

  const forget = () => {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      /* fine */
    }
  };

  const accept = async () => {
    if (!invite) return;
    setBusy(true);
    setError("");
    const { ok, data } = await post("/api/account/invites/redeem", { code });
    setBusy(false);
    if (!ok) {
      setError(data.error ?? "That didn't work. Try again.");
      return;
    }
    forget();
    router.replace(`/swimmers/${invite.swimmerId}`);
    router.refresh();
  };

  return (
    <div>
      <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">You&apos;re invited</p>
      {!invite ? (
        <h1 className="mt-2 text-3xl font-black tracking-tight" role={error ? "alert" : undefined}>
          {error || "Opening your invite…"}
        </h1>
      ) : (
        <>
          <h1 className="mt-2 text-4xl font-black tracking-tight">
            {invite.already ? `You already manage ${invite.displayName}` : `Help manage ${invite.displayName}`}
          </h1>
          {invite.already ? (
            <>
              <p className="mt-3 text-slate-300">This invite is still good. Send the link to the other person.</p>
              <Link href={`/swimmers/${invite.swimmerId}`} className={`mt-6 ${primary}`}>Open the profile</Link>
            </>
          ) : (
            <>
              <p className="mt-3 text-slate-300">
                You&apos;ll see their times and progress, add new meets, and choose who can see the profile. This is for
                the swimmer or their parents.
              </p>
              {invite.signedIn ? (
                <>
                  <button type="button" disabled={busy} onClick={() => void accept()} className={`mt-6 ${primary}`}>
                    {busy ? "One moment…" : "Accept the invite"}
                  </button>
                  <p className="mt-3 text-center text-sm text-slate-400">Signed in as {invite.signedIn}</p>
                </>
              ) : (
                <>
                  <Link href="/signin?new=1&next=/join" className={`mt-6 ${primary}`}>Create a free account</Link>
                  <p className="mt-4 text-center text-sm text-slate-400">
                    Already have one?{" "}
                    <Link href="/signin?next=/join" className="font-bold text-emerald-300 underline">Sign in</Link>
                  </p>
                </>
              )}
              {error && <p role="alert" className="mt-4 text-sm font-semibold text-rose-300">{error}</p>}
            </>
          )}
        </>
      )}
    </div>
  );
}
