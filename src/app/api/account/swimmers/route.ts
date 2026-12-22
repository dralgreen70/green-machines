import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cleanName } from "@/lib/auth/account";
import { CLAIM_PREFIX, claimStatus, matchTypedName, MAX_CLAIMS, MAX_FAMILY } from "@/lib/auth/claims";
import { safeDisplayName } from "@/lib/race/privacy";
import { accountRoute, fail, slow } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";

/**
 * Add a swimmer to your family.
 *
 * { firstName, lastName } looks for the swimmer first. If their times are
 * already here, the answer is `matches` for the parent to pick from; then
 *   { firstName, lastName, confirmId } connects them, or asks the current parent if there is one, and
 *   { firstName, lastName, isNew: true } adds a different swimmer instead.
 * { claimId } (admins only) takes a swimmer no parent manages yet.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const userId = viewer.user.id;
    const body = (await request.json().catch(() => ({}))) as {
      firstName?: unknown;
      lastName?: unknown;
      claimId?: unknown;
      confirmId?: unknown;
      isNew?: unknown;
    };

    if (body.claimId != null) {
      const swimmerId = Number(body.claimId);
      if (!viewer.user.isAdmin) return fail(403, "Ask that swimmer's parent for an invite code.");
      const swimmer = await prisma.swimmer.findFirst({
        where: { id: swimmerId, guardians: { none: {} } },
        select: { id: true },
      });
      if (!swimmer) return fail(404, "That swimmer already has a parent on LaneReel.");
      await prisma.guardian.create({ data: { userId, swimmerId } });
      return NextResponse.json({ ok: true, swimmerId });
    }

    const firstName = cleanName(body.firstName);
    const lastName = cleanName(body.lastName);
    if (!firstName || !lastName) return fail(400, "Enter your swimmer's first and last name.");
    const roster = await prisma.swimmer.findMany({
      select: { id: true, firstName: true, lastName: true, guardians: { select: { userId: true } } },
    });
    const matches = matchTypedName({ firstName, lastName }, roster);

    if (body.confirmId != null) {
      // Only a swimmer whose full name they typed, so ids can't be tried in turn.
      const pick = matches.find((s) => s.id === Number(body.confirmId));
      if (!pick) return fail(404, "Type your swimmer's full name again.");
      if (pick.guardians.some((g) => g.userId === userId)) return fail(409, "That swimmer is already in your family.");
      if (!pick.guardians.length) {
        const mine = await prisma.guardian.count({ where: { userId } });
        if (mine >= MAX_FAMILY && !viewer.user.isAdmin) {
          return fail(429, "That's a lot of swimmers for one family. Contact us and we'll help.");
        }
        await prisma.guardian.create({ data: { userId, swimmerId: pick.id } });
        return NextResponse.json({ ok: true, swimmerId: pick.id });
      }
      const status = claimStatus(userId, pick.id);
      const open = await prisma.swimmerRequest.findMany({
        where: { status: { startsWith: `${CLAIM_PREFIX}${userId}:` } },
        select: { status: true },
      });
      if (!open.some((r) => r.status === status)) {
        if (open.length >= MAX_CLAIMS) return fail(429, "You have several requests waiting. Those need an answer first.");
        await prisma.swimmerRequest.create({ data: { firstName, lastName, status } });
      }
      return NextResponse.json({ ok: true, pending: true });
    }

    if (matches.length && body.isNew !== true) {
      await slow();
      const others = matches.filter((s) => !s.guardians.some((g) => g.userId === userId));
      if (!others.length) return fail(409, "That swimmer is already in your family.");
      const found = await Promise.all(
        others.slice(0, 5).map(async (s) => {
          const [times, last] = await Promise.all([
            prisma.swimTime.count({ where: { swimmerId: s.id } }),
            prisma.swimTime.findFirst({
              where: { swimmerId: s.id },
              orderBy: { date: "desc" },
              select: { meetName: true, date: true },
            }),
          ]);
          return {
            id: s.id,
            displayName: safeDisplayName(s.firstName, s.lastName),
            times,
            lastMeet: last ? { name: last.meetName, date: last.date } : null,
            hasParent: s.guardians.length > 0,
          };
        })
      );
      return NextResponse.json({ matches: found });
    }

    const lower = (text: string) => text.toLowerCase();
    if (roster.some((s) => lower(s.firstName) === lower(firstName) && lower(s.lastName) === lower(lastName))) {
      return fail(409, "Another swimmer has exactly that name. Add a middle initial to the first name to tell them apart.");
    }
    const swimmer = await prisma.swimmer.create({
      data: { firstName, lastName, guardians: { create: { userId } } },
      select: { id: true },
    });
    return NextResponse.json({ ok: true, swimmerId: swimmer.id });
  });
}

/** Take a swimmer out of your family, for example after picking the wrong one: { swimmerId }. */
export async function DELETE(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId)) return fail(400, "Pick a swimmer.");
    // Codes this parent handed out stop working too.
    const [removed] = await prisma.$transaction([
      prisma.guardian.deleteMany({ where: { userId: viewer.user.id, swimmerId } }),
      prisma.invite.deleteMany({ where: { createdById: viewer.user.id, swimmerId, usedAt: null } }),
    ]);
    if (!removed.count) return fail(404, "That swimmer isn't in your family.");
    return NextResponse.json({ ok: true });
  });
}
