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

interface Match {
  id: number;
  displayName: string;
  times: number;
  lastMeet: { name: string; date: string } | null;
  hasParent: boolean;
}

interface Account {
  /** Swimmers this parent asked to join, not answered yet. */
  waiting: Array<{ id: number; displayName: string }>;
  /** People asking to join a swimmer this parent (or the admin) can answer for. */
  approvals: Array<{ id: number; email: string; swimmer: string; mine: boolean }>;
  email: string;
  isAdmin: boolean;
  swimmers: MySwimmer[];
  unclaimed: Array<{ id: number; firstName: string; lastName: string; times: number }>;
}

const field = "w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white";
const card = "rounded-3xl border border-slate-800 bg-slate-900/60 p-5";

async function post(url: string, body: unknown, method = "POST"): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method,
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
  const [matches, setMatches] = useState<Match[] | null>(null);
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

  const run = async (key: string, url: string, body: unknown, success: string, method?: string) => {
    setBusy(key);
    setMessage(null);
    const { ok, data } = await post(url, body, method);
    setBusy("");
    if (!ok) {
      setMessage({ tone: "error", text: String(data.error ?? "That didn't work.") });
      return false;
    }
    setMessage({ tone: "ok", text: success });
    await load();
    return true;
  };

  /** Look the swimmer up, or act on what the lookup found. */
  const addSwimmer = async (choice: { confirmId?: number; isNew?: boolean } = {}) => {
    setBusy("add");
    setMessage(null);
    const { ok, data } = await post("/api/account/swimmers", { firstName, lastName, ...choice });
    setBusy("");
    if (!ok) {
      setMessage({ tone: "error", text: String(data.error ?? "That didn't work.") });
      return;
    }
    if (Array.isArray(data.matches)) {
      setMatches(data.matches as Match[]);
      return;
    }
    const name = firstName.trim();
    setMessage({
      tone: "ok",
      text: data.pending ? `Request sent to ${name}'s current parent.` : `${name} is in your family.`,
    });
    setMatches(null);
    setFirstName("");
    setLastName("");
    await load();
  };

  const makeInvite = async (swimmerId: number) => {
    setBusy(`invite-${swimmerId}`);
    setMessage(null);
    const { ok, data } = await post("/api/account/invites", { swimmerId });
    setBusy("");
    if (ok) setInvites((m) => ({ ...m, [swimmerId]: data as { code: string; expiresAt: string } }));
    else setMessage({ tone: "error", text: String(data.error ?? "Couldn't make a code.") });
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

      {account.approvals.length > 0 && (
        <section className={`mt-6 ${card} border-amber-500/40`}>
          <h2 className="text-lg font-extrabold">People asking to join your swimmers</h2>
          <p className="mt-1 text-sm text-slate-400">Say yes only if you know them. They&apos;ll see the full name and can add times.</p>
          <ul className="mt-3 divide-y divide-slate-800">
            {account.approvals.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-all font-bold">{a.email}</p>
                  <p className="text-sm text-slate-400">
                    wants to join {a.swimmer}
                    {a.mine ? "" : ". Their current parent can answer this; step in only if there's a dispute."}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={() => void run(`ok-${a.id}`, "/api/account/claims", { requestId: a.id, approve: true }, `${a.email} can now see ${a.swimmer}.`)}
                    className="rounded-full bg-emerald-400 px-4 py-1.5 text-sm font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={() => void run(`no-${a.id}`, "/api/account/claims", { requestId: a.id, approve: false }, "Request declined.")}
                    className="rounded-full border border-slate-700 px-4 py-1.5 text-sm font-bold hover:border-slate-500 disabled:opacity-60"
                  >
                    Decline
                  </button>
                  {account.isAdmin && !a.mine && (
                    <button
                      type="button"
                      disabled={busy !== ""}
                      onClick={() => {
                        if (window.confirm(`Give ${a.swimmer} to ${a.email} and remove the current parent?`))
                          void run(`swap-${a.id}`, "/api/account/claims", { requestId: a.id, approve: true, replace: true }, `${a.swimmer} now belongs to ${a.email}.`);
                      }}
                      className="rounded-full border border-rose-400/60 px-4 py-1.5 text-sm font-bold text-rose-200 hover:border-rose-300 disabled:opacity-60"
                    >
                      Replace parent
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6 space-y-4">
        {account.swimmers.length === 0 && account.waiting.length === 0 && (
          <div className={card}>
            <p className="text-lg font-bold">No swimmers yet.</p>
            <p className="mt-1 text-slate-300">Add your swimmer below, or enter an invite code from another parent.</p>
          </div>
        )}
        {account.waiting.map((w) => (
          <div key={w.id} className={card}>
            <h2 className="text-2xl font-extrabold">{w.displayName}</h2>
            <p className="mt-1 text-sm text-amber-200">Waiting for their current parent to say yes. An invite code from them works right away.</p>
          </div>
        ))}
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
                  <Link href={`/swimmers/${s.id}`} className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 hover:bg-emerald-300">
                    Times and progress
                  </Link>
                  <Link href="/recap" className="rounded-full border border-slate-700 px-4 py-2 text-sm font-bold hover:border-slate-500">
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
                    onClick={() => void makeInvite(s.id)}
                    className="text-sm font-bold text-emerald-300 underline disabled:opacity-60"
                  >
                    {busy === `invite-${s.id}` ? "Making a code…" : `Invite another parent to ${s.firstName}`}
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy !== ""}
                  onClick={() => {
                    if (window.confirm(`Remove ${s.firstName} from your family? Their times stay on LaneReel.`))
                      void run(`leave-${s.id}`, "/api/account/swimmers", { swimmerId: s.id }, `${s.firstName} was removed from your family.`, "DELETE");
                  }}
                  className="mt-3 block text-sm text-slate-400 underline hover:text-slate-200 disabled:opacity-60"
                >
                  Not my swimmer? Remove
                </button>
              </div>
            </div>
          );
        })}
      </section>

      <section className={`mt-6 ${card}`}>
        <h2 className="text-lg font-extrabold">Add a swimmer</h2>
        <form
          className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            void addSwimmer();
          }}
        >
          <input aria-label="First name" placeholder="First name" required value={firstName} onChange={(e) => { setFirstName(e.target.value); setMatches(null); }} className={field} />
          <input aria-label="Last name" placeholder="Last name" required value={lastName} onChange={(e) => { setLastName(e.target.value); setMatches(null); }} className={field} />
          <button type="submit" disabled={busy !== ""} className="rounded-full bg-emerald-400 px-5 py-2.5 font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60">
            {busy === "add" ? "Looking…" : "Find or add"}
          </button>
        </form>
        {matches && (
          <div role="status" className="mt-4 rounded-2xl border border-emerald-400/40 bg-slate-950 p-4">
            <p className="font-bold">{matches.length === 1 ? "We already have times for this swimmer. Is this yours?" : "Which one is yours?"}</p>
            <ul className="mt-2 divide-y divide-slate-800">
              {matches.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <p className="font-bold">{m.displayName}</p>
                    <p className="text-sm text-slate-400">
                      {m.times} {m.times === 1 ? "swim" : "swims"}
                      {m.lastMeet
                        ? ` · last swam at ${m.lastMeet.name}, ${new Date(m.lastMeet.date).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}`
                        : ""}
                    </p>
                  </div>
                  <div className="max-w-[16rem]">
                    <button
                      type="button"
                      disabled={busy !== ""}
                      onClick={() => void addSwimmer({ confirmId: m.id })}
                      className="rounded-full bg-emerald-400 px-4 py-2 text-sm font-black text-emerald-950 hover:bg-emerald-300 disabled:opacity-60"
                    >
                      {m.hasParent ? "Ask to join" : "Yes, that's my swimmer"}
                    </button>
                    {m.hasParent && (
                      <p className="mt-1.5 text-xs text-slate-400">Already has a parent here. They&apos;ll get your request, or can give you an invite code.</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy !== ""}
              onClick={() => void addSwimmer({ isNew: true })}
              className="mt-2 text-sm font-bold text-emerald-300 underline disabled:opacity-60"
            >
              Not mine, add a new swimmer
            </button>
          </div>
        )}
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
            Admin only. Add the ones in your family. For the others, send the parent a code: they sign up, enter it, and they&apos;re connected right away.
          </p>
          <ul className="mt-3 divide-y divide-slate-800">
            {account.unclaimed.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="font-bold">{s.firstName} {s.lastName}</span>
                  <span className="ml-2 text-sm text-slate-400">{s.times} swims</span>
                </span>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {invites[s.id] ? (
                    <code className="rounded-lg bg-slate-950 px-3 py-1.5 font-mono font-black text-emerald-300">{invites[s.id]!.code}</code>
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== ""}
                      onClick={() => void makeInvite(s.id)}
                      className="rounded-full border border-slate-700 px-4 py-1.5 text-sm font-bold hover:border-slate-500 disabled:opacity-60"
                    >
                      Code for their parent
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={() => void run(`claim-${s.id}`, "/api/account/swimmers", { claimId: s.id }, `${s.firstName} is in your family.`)}
                    className="rounded-full border border-slate-700 px-4 py-1.5 text-sm font-bold hover:border-slate-500 disabled:opacity-60"
                  >
                    {busy === `claim-${s.id}` ? "Adding…" : "Add to my family"}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
