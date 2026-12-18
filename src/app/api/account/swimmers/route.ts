import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { cleanName } from "@/lib/auth/account";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";

/**
 * Add a swimmer to your family: { firstName, lastName } for a new swimmer,
 * or { claimId } (admins only) for a swimmer already on the site that no
 * parent manages yet. Anyone else joins an existing swimmer with an invite code.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const userId = viewer.user.id;
    const body = (await request.json().catch(() => ({}))) as { firstName?: unknown; lastName?: unknown; claimId?: unknown };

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
    const existing = await prisma.swimmer.findFirst({
      where: { firstName: { equals: firstName, mode: "insensitive" }, lastName: { equals: lastName, mode: "insensitive" } },
      select: { id: true, guardians: { select: { userId: true } } },
    });
    if (existing) {
      if (existing.guardians.some((g) => g.userId === userId)) return fail(409, "That swimmer is already in your family.");
      return fail(
        409,
        existing.guardians.length
          ? "A swimmer with that name is already on LaneReel. Ask their parent for an invite code."
          : "A swimmer with that name is already on LaneReel. Contact us to get access."
      );
    }
    const swimmer = await prisma.swimmer.create({
      data: { firstName, lastName, guardians: { create: { userId } } },
      select: { id: true },
    });
    return NextResponse.json({ ok: true, swimmerId: swimmer.id });
  });
}
