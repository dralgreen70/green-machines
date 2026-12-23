import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { accountRoute, fail } from "@/lib/auth/respond";
import { manages } from "@/lib/auth/results";
import { getViewer, isMissingTable } from "@/lib/auth/viewer";
import { cleanNames } from "@/lib/sync/results";

/** For a swimmer you manage: { swimmerId, clubs, aliases } sets the teams and names to look for in posted results. */
export async function PUT(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown; clubs?: unknown; aliases?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId)) return fail(400, "Pick a swimmer.");
    if (!(await manages(viewer.user.id, swimmerId))) return fail(404, "You don't manage that swimmer.");
    const data = { clubs: cleanNames(body.clubs), aliases: cleanNames(body.aliases), updatedAt: new Date() };
    try {
      await prisma.swimmerSource.upsert({ where: { swimmerId }, create: { swimmerId, ...data }, update: data });
    } catch (error) {
      if (isMissingTable(error)) return fail(503, "This isn't switched on yet. Check back soon.");
      throw error;
    }
    return NextResponse.json({ ok: true });
  });
}
