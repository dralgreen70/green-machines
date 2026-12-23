"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { safeDisplayName } from "@/lib/race/privacy";
import CutSettings, { type CutProfile } from "./CutSettings";
import FavoriteButton from "./FavoriteButton";
import InviteLink from "./InviteLink";
import InvitePanel from "./InvitePanel";
import ResultsSettings, { HeldResults, type ResultsInfo } from "./ResultsSettings";
import ShareLink from "./ShareLink";
import FindSwimmers, { cardDetail, type Card } from "./FindSwimmers";

interface MySwimmer {
  id: number;
  firstName: string;
  lastName: string;
  times: number;
  managers: number;
  cuts: CutProfile | null;
  /** Null until it's switched on. */
  results: ResultsInfo | null;
  hidden: boolean;
}

interface Account {
  /** Swimmers this account follows; null until favorites are switched on. */
  favorites: Card[] | null;
  /** Swimmers this parent asked to join, not answered yet. */
  waiting: Array<{ id: number; displayName: string }>;
  /** People asking to join a swimmer this parent (or the admin) can answer for. */
  approvals: Array<{ id: number; email: string; swimmer: string; mine: boolean }>;
  email: string;
  /** New-PB emails; null until the setting is switched on. */
  pbEmails: boolean | null;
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
          <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">LaneReel</p>
          <h1 className="mt-2 text-4xl font-black tracking-tight">My swimmers</h1>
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

      <FindSwimmers
        favorites={account.favorites && account.favorites.map((f) => f.id)}
        managed={account.swimmers.map((s) => s.id)}
        onChange={(text) => {
          if (text) setMessage({ tone: "ok", text });
          void load();
        }}
      />

      {account.approvals.length > 0 && (
        <section className={`mt-6 ${card} border-amber-500/40`}>
          <h2 className="text-lg font-extrabold">People asking to help manage a swimmer</h2>
          <p className="mt-1 text-sm text-slate-400">Say yes only if you know them. They&apos;ll see the full name, and can add times and hide the profile.</p>
          <ul className="mt-3 divide-y divide-slate-800">
            {account.approvals.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-all font-bold">{a.email}</p>
                  <p className="text-sm text-slate-400">
                    wants to manage {a.swimmer}
                    {a.mine ? "" : ". Their current manager can answer this; step in only if there's a dispute."}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={() => void run(`ok-${a.id}`, "/api/account/claims", { requestId: a.id, approve: true }, `${a.email} can now manage ${a.swimmer}.`)}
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
                        if (window.confirm(`Give ${a.swimmer} to ${a.email} and remove whoever manages them now?`))
                          void run(`swap-${a.id}`, "/api/account/claims", { requestId: a.id, approve: true, replace: true }, `${a.swimmer} is now managed by ${a.email}.`);
                      }}
                      className="rounded-full border border-rose-400/60 px-4 py-1.5 text-sm font-bold text-rose-200 hover:border-rose-300 disabled:opacity-60"
                    >
                      Replace manager
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <h2 className="text-2xl font-extrabold">Favorites</h2>
        {account.favorites == null ? (
          <p className="mt-2 text-slate-400">Favorites aren&apos;t switched on yet. Check back soon.</p>
        ) : account.favorites.length === 0 ? (
          <p className="mt-2 text-slate-300">None yet. Search for a swimmer above and tap Favorite to follow them.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-800">
            {account.favorites.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <Link href={`/swimmers/${f.id}`} className="text-lg font-extrabold hover:text-emerald-200">{f.displayName}</Link>
                  <p className="text-sm text-slate-400">{cardDetail(f)}</p>
                </div>
                <FavoriteButton swimmerId={f.id} favorite onChange={() => void load()} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 space-y-4">
        {(account.swimmers.length > 0 || account.waiting.length > 0) && (
          <h2 className="pt-2 text-2xl font-extrabold">Profiles you manage</h2>
        )}
        {account.waiting.map((w) => (
          <div key={w.id} className={card}>
            <h3 className="text-2xl font-extrabold">{w.displayName}</h3>
            <p className="mt-1 text-sm text-amber-200">Waiting for the person who manages this profile to say yes. An invite code from them works right away.</p>
          </div>
        ))}
        {account.swimmers.map((s) => {
          const invite = invites[s.id];
          return (
            <div key={s.id} className={card}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-2xl font-extrabold">{s.firstName} {s.lastName}</h3>
                  <p className="text-sm text-slate-400">
                    {s.times} {s.times === 1 ? "swim" : "swims"} · {s.hidden ? "hidden from everyone else" : `others see ${safeDisplayName(s.firstName, s.lastName)}`}
                    {s.managers > 1 ? ` · ${s.managers} people manage this` : ""}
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
              {s.results && (
                <HeldResults
                  firstName={s.firstName}
                  held={s.results.held}
                  busy={busy !== ""}
                  onAnswer={(team, mine) =>
                    void run(
                      `held-${s.id}`,
                      "/api/account/matches",
                      { swimmerId: s.id, team, mine },
                      mine ? `Thanks. ${s.firstName}'s swims for ${team} will be added at the next results check.` : "Thanks. Those swims stay out."
                    )
                  }
                />
              )}
              <div className="mt-4 border-t border-slate-800 pt-4">
                <InvitePanel
                  swimmerId={s.id}
                  displayName={safeDisplayName(s.firstName, s.lastName)}
                  hidden={s.hidden}
                  invite={invite}
                  busy={busy !== ""}
                  onMakeInvite={() => void makeInvite(s.id)}
                />
                <CutSettings
                  key={JSON.stringify(s.cuts)}
                  firstName={s.firstName}
                  cuts={s.cuts}
                  busy={busy !== ""}
                  onSave={(next) =>
                    void run(
                      `cuts-${s.id}`,
                      "/api/account/cuts",
                      { swimmerId: s.id, ...(next ?? { table: null }) },
                      next ? `Saved. Race Studio now knows ${s.firstName}'s next cut.` : "Forgotten.",
                      "PUT"
                    )
                  }
                />
                {s.results && (
                  <ResultsSettings
                    key={`results-${s.results.clubs.join()}|${s.results.aliases.join()}`}
                    firstName={s.firstName}
                    info={s.results}
                    busy={busy !== ""}
                    onSave={(next) =>
                      void run(
                        `results-${s.id}`,
                        "/api/account/results",
                        { swimmerId: s.id, ...next },
                        `Saved. The next check goes back through the past year of results for ${s.firstName}.`,
                        "PUT"
                      )
                    }
                  />
                )}
                <button
                  type="button"
                  disabled={busy !== ""}
                  onClick={() =>
                    void run(
                      `hide-${s.id}`,
                      "/api/account/swimmers",
                      { swimmerId: s.id, hidden: !s.hidden },
                      s.hidden
                        ? `People with an account can find ${s.firstName} again.`
                        : `${s.firstName}'s profile is hidden. Links you've already shared still work.`,
                      "PATCH"
                    )
                  }
                  className="mt-3 block text-sm font-bold text-emerald-300 underline disabled:opacity-60"
                >
                  {s.hidden ? "Show this profile to others" : "Hide this profile from others"}
                </button>
                <button
                  type="button"
                  disabled={busy !== ""}
                  onClick={() => {
                    if (window.confirm(`Stop managing ${s.firstName}? Their times stay on LaneReel.`))
                      void run(`leave-${s.id}`, "/api/account/swimmers", { swimmerId: s.id }, `${s.firstName} is no longer managed by you.`, "DELETE");
                  }}
                  className="mt-3 block text-sm text-slate-400 underline hover:text-slate-200 disabled:opacity-60"
                >
                  Not my swimmer? Stop managing
                </button>
              </div>
            </div>
          );
        })}
      </section>

      <section className={`mt-4 flex flex-wrap items-center justify-between gap-3 ${card}`}>
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="text-lg font-extrabold">Invite anyone to LaneReel</h2>
          <p className="mt-1 text-sm text-slate-400">A plain sign-up link for any swimmer, parent or team.</p>
        </div>
        <ShareLink path="/invite" text="Track your swim times and race your old self in 3D on LaneReel:" label="Share LaneReel" strong={false} />
      </section>

      <section className={`mt-4 ${card}`}>
        <h2 className="text-lg font-extrabold">Have an invite code?</h2>
        <p className="mt-1 text-sm text-slate-400">Whoever manages a swimmer can make one from this page.</p>
        <form
          className="mt-3 flex flex-col gap-3 sm:flex-row"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run("redeem", "/api/account/invites/redeem", { code }, "You're in! You can manage that swimmer now.")) setCode("");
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

      {account.pbEmails != null && (
        <section id="email" className={`mt-4 scroll-mt-20 ${card}`}>
          <h2 className="text-lg font-extrabold">Emails</h2>
          <label className="mt-3 flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={account.pbEmails}
              disabled={busy !== ""}
              onChange={(e) =>
                void run("pb-emails", "/api/account/email", { pbRecaps: e.target.checked }, e.target.checked ? "New PB emails are on." : "New PB emails are off.", "PATCH")
              }
              className="mt-1 h-5 w-5 accent-emerald-400"
            />
            <span>
              <span className="block font-bold">New PB emails</span>
              <span className="text-sm text-slate-400">
                When a swimmer you manage or follow gets a new best, with a race against the old one. At most one email a day.
              </span>
            </span>
          </label>
        </section>
      )}

      {account.isAdmin && account.unclaimed.length > 0 && (
        <section className={`mt-4 ${card} border-amber-500/40`}>
          <h2 className="text-lg font-extrabold">Swimmers nobody manages yet</h2>
          <p className="mt-1 text-sm text-slate-400">
            Admin only. Families can find and claim these themselves, or you can send them a link.
          </p>
          <ul className="mt-3 divide-y divide-slate-800">
            {account.unclaimed.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <span>
                  <span className="font-bold">{s.firstName} {s.lastName}</span>
                  <span className="ml-2 text-sm text-slate-400">{s.times} swims</span>
                </span>
                <span className="flex flex-wrap items-center justify-end gap-2">
                  {invites[s.id] ? (
                    <InviteLink {...invites[s.id]!} swimmer={safeDisplayName(s.firstName, s.lastName)} />
                  ) : (
                    <button
                      type="button"
                      disabled={busy !== ""}
                      onClick={() => void makeInvite(s.id)}
                      className="rounded-full border border-slate-700 px-4 py-1.5 text-sm font-bold hover:border-slate-500 disabled:opacity-60"
                    >
                      Invite their parent
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy !== ""}
                    onClick={() => void run(`claim-${s.id}`, "/api/account/swimmers", { claimId: s.id }, `You now manage ${s.firstName}.`)}
                    className="rounded-full border border-slate-700 px-4 py-1.5 text-sm font-bold hover:border-slate-500 disabled:opacity-60"
                  >
                    {busy === `claim-${s.id}` ? "Adding…" : "Manage"}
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
