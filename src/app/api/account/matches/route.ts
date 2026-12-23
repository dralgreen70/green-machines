import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accountRoute, fail } from "@/lib/auth/respond";
import { manages } from "@/lib/auth/results";
import { getViewer, isMissingTable } from "@/lib/auth/viewer";
import { cleanNames } from "@/lib/sync/results";

/**
 * Answer "is this your swimmer?" for one team: { swimmerId, team, mine }.
 * Yes adds the team, so the next check imports those swims. No leaves them out for good.
 */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown; team?: unknown; mine?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId) || typeof body.team !== "string" || typeof body.mine !== "boolean") return fail(400, "Pick an answer.");
    if (!(await manages(viewer.user.id, swimmerId))) return fail(404, "You don't manage that swimmer.");
    const where = { swimmerId, team: body.team, status: "open" };
    try {
      if (!(await prisma.heldMatch.count({ where }))) return fail(404, "That's already been answered.");
      if (body.mine) {
        const known = await prisma.swimmerSource.findUnique({ where: { swimmerId }, select: { clubs: true } });
        const data = { clubs: cleanNames([...(known?.clubs ?? []), body.team]), updatedAt: new Date() };
        await prisma.$transaction([
          prisma.swimmerSource.upsert({ where: { swimmerId }, create: { swimmerId, ...data }, update: data }),
          prisma.heldMatch.deleteMany({ where }),
        ]);
      } else await prisma.heldMatch.updateMany({ where, data: { status: "no" } });
    } catch (error) {
      if (isMissingTable(error)) return fail(503, "This isn't switched on yet. Check back soon.");
      throw error;
    }
    return NextResponse.json({ ok: true });
  });
}
