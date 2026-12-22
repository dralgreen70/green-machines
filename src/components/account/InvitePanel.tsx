"use client";

import InviteLink from "./InviteLink";
import ShareLink from "./ShareLink";

/** A swimmer's invites, by who they're for. Only the last one gives any control. */
export default function InvitePanel({
  swimmerId,
  displayName,
  hidden,
  invite,
  busy,
  onMakeInvite,
}: {
  swimmerId: number;
  displayName: string;
  /** Nobody can follow a hidden profile, so only managers can be invited. */
  hidden: boolean;
  invite?: { code: string; expiresAt: string };
  busy: boolean;
  onMakeInvite: () => void;
}) {
  const row = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3";
  return (
    <section aria-label={`Invite people to ${displayName}`}>
      <h4 className="text-lg font-extrabold">Invite people</h4>
      <div className="mt-1 divide-y divide-slate-800">
        {hidden ? (
          <p className="py-3 text-sm text-slate-400">Show this profile to others to invite friends and family.</p>
        ) : (
          <>
            <div className={row}>
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-bold">Friends and teammates</p>
                <p className="text-sm text-slate-400">They sign up, get their own profile, and can follow. Good for group chats.</p>
              </div>
              <ShareLink path={`/follow/${swimmerId}`} text={`Join ${displayName} on LaneReel and set up your own swim profile:`} label="Invite friends" />
            </div>
            <div className={row}>
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-bold">Parents and family, to follow</p>
                <p className="text-sm text-slate-400">They see times, meets and races. They can&apos;t change anything.</p>
              </div>
              <ShareLink path={`/follow/${swimmerId}?for=family`} text={`Follow ${displayName}'s swimming on LaneReel:`} label="Invite family" />
            </div>
          </>
        )}
        <div className={row}>
          {invite ? (
            <InviteLink code={invite.code} expiresAt={invite.expiresAt} swimmer={displayName} />
          ) : (
            <>
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-bold">Someone to help manage</p>
                <p className="text-sm text-slate-400">The swimmer or a parent. They can add times and hide the profile.</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onMakeInvite}
                className="rounded-full border border-slate-700 px-5 py-2.5 font-black hover:border-slate-500 disabled:opacity-60"
              >
                Add a manager
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
