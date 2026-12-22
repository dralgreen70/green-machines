import { after, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cleanName } from "@/lib/auth/account";
import { CLAIM_PREFIX, claimStatus, matchTypedName, MAX_CLAIMS, MAX_FAMILY } from "@/lib/auth/claims";
import { HIDDEN, hiddenSwimmers, swimmerCards } from "@/lib/auth/profiles";
import { accountRoute, fail, slow } from "@/lib/auth/respond";
import { requestMessage } from "@/lib/email/messages";
import { emailUser } from "@/lib/email/send";
import { safeDisplayName } from "@/lib/race/privacy";
import { emailOrigin } from "@/lib/site";
import { getViewer } from "@/lib/auth/viewer";

/**
 * Manage a swimmer: for the swimmer, or their parent. Everyone else follows
 * them as a favorite instead.
 *
 * { firstName, lastName } looks for the swimmer first. If their times are
 * already here, the answer is `matches` to pick from; then
 *   { firstName, lastName, confirmId } connects them, or asks their current manager if there is one, and
 *   { firstName, lastName, isNew: true } adds a different swimmer instead.
 * { claimId } (admins only) takes a swimmer nobody manages yet.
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
      if (!viewer.user.isAdmin) return fail(403, "Only the LaneReel admin can do that.");
      const swimmer = await prisma.swimmer.findFirst({
        where: { id: swimmerId, guardians: { none: {} } },
        select: { id: true },
      });
      if (!swimmer) return fail(404, "Someone already manages that swimmer.");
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
      if (pick.guardians.some((g) => g.userId === userId)) return fail(409, "You already manage that swimmer.");
      if (!pick.guardians.length) {
        const mine = await prisma.guardian.count({ where: { userId } });
        if (mine >= MAX_FAMILY && !viewer.user.isAdmin) {
          return fail(429, "That's a lot of swimmers for one account. Contact us and we'll help.");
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
        const requester = viewer.user.email;
        const link = `${emailOrigin(request.nextUrl.origin)}/account`;
        after(async () => {
          const managers = await prisma.user.findMany({
            where: { id: { in: pick.guardians.map((g) => g.userId) } },
            select: { id: true, email: true },
          });
          const message = requestMessage(safeDisplayName(pick.firstName, pick.lastName), requester, link);
          await Promise.all(managers.map((m) => emailUser(m, `request:${userId}`, message)));
        });
      }
      return NextResponse.json({ ok: true, pending: true });
    }

    if (matches.length && body.isNew !== true) {
      await slow();
      const others = matches.filter((s) => !s.guardians.some((g) => g.userId === userId));
      if (!others.length) return fail(409, "You already manage that swimmer.");
      const hidden = await hiddenSwimmers();
      const found = (await swimmerCards(others.slice(0, 5).map((s) => s.id))).map((card) =>
        hidden.has(card.id) ? { ...card, times: 0, lastMeet: null } : card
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

/** Stop managing a swimmer, for example after picking the wrong one: { swimmerId }. */
export async function DELETE(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId)) return fail(400, "Pick a swimmer.");
    // Codes this account handed out stop working too.
    const [removed] = await prisma.$transaction([
      prisma.guardian.deleteMany({ where: { userId: viewer.user.id, swimmerId } }),
      prisma.invite.deleteMany({ where: { createdById: viewer.user.id, swimmerId, usedAt: null } }),
    ]);
    if (!removed.count) return fail(404, "You don't manage that swimmer.");
    return NextResponse.json({ ok: true });
  });
}

/** Hide a profile you manage from everyone else, or show it again: { swimmerId, hidden }. */
export async function PATCH(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown; hidden?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId) || typeof body.hidden !== "boolean") return fail(400, "Pick a swimmer.");
    const changed = await prisma.swimmer.updateMany({
      where: { id: swimmerId, guardians: { some: { userId: viewer.user.id } } },
      data: { visibility: body.hidden ? HIDDEN : "private" },
    });
    if (!changed.count) return fail(404, "You don't manage that swimmer.");
    return NextResponse.json({ ok: true });
  });
}
