import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canOpenProfile } from "@/lib/auth/profiles";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer, isMissingTable } from "@/lib/auth/viewer";

/** Follow or unfollow a swimmer: { swimmerId, favorite }. No approval needed. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown; favorite?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId) || typeof body.favorite !== "boolean") return fail(400, "Pick a swimmer.");
    const key = { userId: viewer.user.id, swimmerId };
    try {
      if (!body.favorite) {
        await prisma.favorite.deleteMany({ where: key });
        return NextResponse.json({ ok: true, favorite: false });
      }
      const swimmer = await prisma.swimmer.findUnique({ where: { id: swimmerId }, select: { id: true } });
      if (!swimmer || !(await canOpenProfile(viewer, swimmerId))) return fail(404, "Couldn't find that swimmer.");
      await prisma.favorite.upsert({ where: { userId_swimmerId: key }, create: key, update: {} });
      return NextResponse.json({ ok: true, favorite: true });
    } catch (error) {
      if (isMissingTable(error)) return fail(503, "Favorites aren't switched on yet. Check back soon.");
      throw error;
    }
  });
}
