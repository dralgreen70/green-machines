"use client";

import Link from "next/link";
import FavoriteButton from "./FavoriteButton";
import SetUpProfile from "./SetUpProfile";

const primary = "block w-full rounded-full bg-emerald-400 px-5 py-3 text-center font-black text-emerald-950 hover:bg-emerald-300";
const link = "font-bold text-emerald-300 underline";

/**
 * Where every shared invite lands.
 * - friends: join, set up your own profile, follow whoever sent it
 * - family: join and follow the swimmer, no profile of your own needed
 * - no swimmer: a plain invitation to LaneReel
 */
export default function InviteLanding({
  swimmer,
  family = false,
  path,
  signedIn,
  following = false,
  manages = false,
  hasSwimmers,
}: {
  swimmer: { id: number; displayName: string } | null;
  family?: boolean;
  /** This page, to come back to after signing up. */
  path: string;
  signedIn: boolean;
  following?: boolean;
  /** This visitor manages the swimmer the link is about. */
  manages?: boolean;
  /** This visitor already has a swimmer of their own. */
  hasSwimmers: boolean;
}) {
  const here = encodeURIComponent(path);
  const name = swimmer?.displayName;

  if (!signedIn) {
    const points = family
      ? ["See their best times and progress", "Look back at every meet, swim by swim", "Watch their races in 3D"]
      : ["Set up your own swimmer profile", "See your best times and how much you've dropped", "Race your old self in 3D and share the video"];
    return (
      <div>
        <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">You&apos;re invited</p>
        <h1 className="mt-2 text-4xl font-black tracking-tight">
          {family && name ? `Follow ${name} on LaneReel` : name ? `Join ${name} on LaneReel` : "Join LaneReel"}
        </h1>
        <ul className="mt-4 space-y-2 text-lg text-slate-300">
          {points.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <Link href={`/signin?new=1&next=${here}`} className={`mt-6 ${primary}`}>Sign up free</Link>
        <p className="mt-4 text-center text-sm text-slate-400">
          Already have an account? <Link href={`/signin?next=${here}`} className={link}>Sign in</Link>
        </p>
        <p className="mt-8 text-center text-sm text-slate-400">
          Just looking? <Link href="/race" className={link}>Try the 3D race</Link>, no account needed.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="text-sm font-bold uppercase tracking-[0.3em] text-emerald-300">You&apos;re in</p>
      {swimmer ? (
        <>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-3xl font-black tracking-tight">
              <Link href={`/swimmers/${swimmer.id}`} className="hover:text-emerald-200">{name}</Link>
            </h1>
            {!manages && <FavoriteButton swimmerId={swimmer.id} favorite={following} />}
          </div>
          <p className="mt-2 text-slate-300">
            {manages ? "This is the page your invite opens." : `Tap Favorite to follow ${name}'s times and races.`}
          </p>
        </>
      ) : (
        <h1 className="mt-3 text-3xl font-black tracking-tight">Welcome to LaneReel</h1>
      )}
      {swimmer && family ? (
        <Link href={`/swimmers/${swimmer.id}`} className={`mt-6 ${primary}`}>See {name}&apos;s times</Link>
      ) : (
        <>
          <div className="mt-8 border-t border-slate-800 pt-8">
            {hasSwimmers ? <Link href="/account" className={primary}>Go to My swimmers</Link> : <SetUpProfile />}
          </div>
          {!hasSwimmers && (
            <p className="mt-6 text-center">
              {swimmer ? (
                <Link href={`/swimmers/${swimmer.id}`} className={link}>Skip, just show me {name}</Link>
              ) : (
                <Link href="/account" className={link}>I don&apos;t swim. Find someone to follow</Link>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}
