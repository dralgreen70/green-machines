import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { readCutProfile } from "@/lib/auth/cuts";
import { accountRoute, fail } from "@/lib/auth/respond";
import { getViewer, isMissingTable } from "@/lib/auth/viewer";

/**
 * For a swimmer you manage: { swimmerId, table: "girls" | "boys", month, year }
 * sets which time standards to use; { swimmerId, table: null } forgets it.
 */
export async function PUT(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const body = (await request.json().catch(() => ({}))) as { swimmerId?: unknown; table?: unknown; month?: unknown; year?: unknown };
    const swimmerId = Number(body.swimmerId);
    if (!Number.isInteger(swimmerId)) return fail(400, "Pick a swimmer.");
    const mine = await prisma.guardian.findUnique({
      where: { userId_swimmerId: { userId: viewer.user.id, swimmerId } },
      select: { swimmerId: true },
    });
    if (!mine) return fail(404, "You don't manage that swimmer.");
    const profile = body.table == null ? null : readCutProfile(body);
    if (body.table != null && !profile) return fail(400, "Pick girls or boys, and a birth month and year.");
    try {
      if (!profile) await prisma.swimmerCuts.deleteMany({ where: { swimmerId } });
      else {
        const data = { cutTable: profile.table, birthMonth: profile.month, birthYear: profile.year, updatedAt: new Date() };
        await prisma.swimmerCuts.upsert({ where: { swimmerId }, create: { swimmerId, ...data }, update: data });
      }
    } catch (error) {
      if (isMissingTable(error)) return fail(503, "Time cuts aren't switched on yet. Check back soon.");
      throw error;
    }
    return NextResponse.json({ ok: true });
  });
}
