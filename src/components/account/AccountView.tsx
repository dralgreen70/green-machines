"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { safeDisplayName } from "@/lib/race/privacy";

interface MySwimmer {
  id: number;
  firstName: string;
  lastName: string;
  times: number;
  parents: number;
}

interface Account {
  email: string;
  isAdmin: boolean;
  swimmers: MySwimmer[];
  unclaimed: Array<{ id: number; firstName: string; lastName: string; times: number }>;
}

const field = "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";
const card = "rounded-3xl border border-slate-800 bg-slate-900/60 p-5";

async function post(url: string, body: unknown): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = res ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : { error: "No connection." };
  return { ok: Boolean(res?.ok), data };
}

export default function AccountView() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [notice, setNotice] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [invites, setInvites] = useState<Record<number, { code: string; expiresAt: string }>>({});

  const load = useCallback(async () => {
    const res = await fetch("/api/account").catch(() => null);
    if (res?.status === 401) {
      router.replace("/signin?next=/account");
      return;
    }
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) {
      setNotice(data.error ?? "Couldn't load your account.");
      return;
    }
    setAccount(data as Account);
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string, url: string, body: unknown, success: string) => {
    setBusy(key);
    setMessage(null);
    const { ok, data } = await post(url, body);
    setBusy("");
    if (!ok) {
      setMessage({ tone: "error", text: String(data.error ?? "That didn't work.") });
      return false;
    }
    setMessage({ tone: "ok", text: success });
    await load();
    return true;
  };

  const signOut = async () => {
    await fetch("/api/account/session", { method: "DELETE" });
    router.replace("/");
    router.refresh();
  };

  if (notice) return <p className="text-slate-300">{notice}</p>;
  if (!account) return <p className="text-slate-400">Loading…</p>;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">My swimmers</p>
          <h1 className="mt-2 text-4xl font-black tracking-tight">Your family</h1>
          <p className="mt-1 text-sm text-slate-400">Signed in as {account.email}</p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded-full border border-slate-700 px-4 py-2 text-sm font-bold text-slate-200 hover:border-slate-500"
        >
          Sign out
        </button>
      </div>

      {message && (
        <p className={`mt-5 rounded-2xl px-4 py-3 text-sm font-semibold ${message.tone === "ok" ? "bg-emerald-500/15 text-emerald-200" : "bg-rose-500/15 text-rose-200"}`}>
          {message.text}
        </p>
      )}

      <section className="mt-6 space-y-4">
        {account.swimmers.length === 0 && (
          <div className={card}>
            <p className="text-lg font-bold">No swimmers yet.</p>
            <p className="mt-1 text-slate-300">Add your swimmer below, or enter an invite code from another parent.</p>
          </div>
        )}
        {account.swimmers.map((s) => {
          const invite = invites[s.id];
          return (
            <div key={s.id} className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-2xl font-extrabold">{s.firstName} {s.lastName}</h2>
                  <p className="text-sm text-slate-400">
                    {s.times} {s.times === 1 ? "swim" : "swims"} · shown publicly as {safeDisplayName(s.firstName, s.lastName)}
                    {s.parents > 1 ? ` · ${s.parents} parents` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link href="/recap" className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 hover:bg-emerald-300">
                    Recaps
                  </Link>
                  <Link href="/upload" className="rounded-full border border-slate-700 px-4 py-2 text-sm font-bold hover:border-slate-500">
                    Add a meet
                  </Link>
                </div>
              </div>
              <div className="mt-4 border-t border-slate-800 pt-4">
                {invite ? (
                  <div className="text-sm text-slate-300">
                    Give this code to {s.firstName}&apos;s other parent. It works once, until{" "}
                    {new Date(invite.expiresAt).toLocaleDateString()}:
                    <div className="mt-2 flex items-center gap-2">
                      <code className="rounded-xl bg-slate-950 px-4 py-2 font-mono text-xl font-black tracking-widest text-emerald-300">
                        {invite.code}
                      </code>
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard?.writeText(invite.code)}
                        className="rounded-full border border-slate-700 px-3 py-1.5 text-xs font-bold hover:border-slate-500"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={async () => {
                      setBusy(`invite-${s.id}`);
                      setMessage(null);
                      const { ok, data } = await post("/api/account/invites", { swimmerId: s.id });
                      setBusy("");
                      if (ok) setInvites((m) => ({ ...m, [s.id]: data as { code: string; expiresAt: string } }));
                      else setMessage({ tone: "error", text: String(data.error ?? "Couldn't make a code.") });
                    }}
                    className="text-sm font-bold text-emerald-300 underline disabled:opacity-60"
                  >
                    {busy === `invite-${s.id}` ? "Making a code…" : `Invite another parent to ${s.firstName}`}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className={`mt-6 ${card}`}>
        <h2 className="text-lg font-extrabold">Add a swimmer</h2>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("add", "/api/account/swimmers", { firstName, lastName }, `${firstName.trim()} is in your family.`)) {
              setFirstName("");
              setLastName("");
            }
          }}
        >
          <input aria-label="First name" placeholder="First name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className={field} />
          <input aria-label="Last name" placeholder="Last name" required value={lastName} onChange={(e) => setLastName(e.target.value)} className={field} />
          <button type="submit" disabled={busy !== ""} className="rounded-full bg-emerald-400 px-5 py-2.5 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60">
            {busy === "add" ? "Adding…" : "Add"}
          </button>
        </form>
        <p className="mt-2 text-xs text-slate-400">
          Their full name stays private to your family. Shared pages show first name and last initial.
        </p>
      </section>

      <section className={`mt-4 ${card}`}>
        <h2 className="text-lg font-extrabold">Have an invite code?</h2>
        <p className="mt-1 text-sm text-slate-400">Another parent can make one from their LaneReel account.</p>
        <form
          className="mt-3 flex flex-col gap-3 sm:flex-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("redeem", "/api/account/invites/redeem", { code }, "You're in! Their swimmer is now in your family.")) setCode("");
          }}
        >
          <input
            aria-label="Invite code"
            placeholder="LR-XXXX-XXXX"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${field} font-mono uppercase tracking-widest`}
          />
          <button type="submit" disabled={busy !== ""} className="rounded-full border border-emerald-400 px-5 py-2.5 font-black text-emerald-200 hover:bg-emerald-400/10 disabled:opacity-60">
            {busy === "redeem" ? "Checking…" : "Join"}
          </button>
        </form>
      </section>

      {account.isAdmin && account.unclaimed.length > 0 && (
        <section className={`mt-4 ${card} border-amber-500/40`}>
          <h2 className="text-lg font-extrabold">Swimmers without a parent yet</h2>
          <p className="mt-1 text-sm text-slate-400">
            Admin only. Claim the ones in your family; invite other parents to theirs with a code afterwards.
          </p>
          <ul className="mt-3 divide-y divide-slate-800">
            {account.unclaimed.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="font-bold">{s.firstName} {s.lastName}</span>
                  <span className="ml-2 text-sm text-slate-400">{s.times} swims</span>
                </span>
                <button
                  type="button"
                  disabled={busy !== ""}
                  onClick={() => void run(`claim-${s.id}`, "/api/account/swimmers", { claimId: s.id }, `${s.firstName} is in your family.`)}
                  className="rounded-full border border-slate-700 px-4 py-1.5 text-sm font-bold hover:border-slate-500 disabled:opacity-60"
                >
                  {busy === `claim-${s.id}` ? "Adding…" : "Add to my family"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
