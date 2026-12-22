import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeEmail, passwordProblem } from "@/lib/auth/account";
import { CLAIM_PREFIX, parseClaim } from "@/lib/auth/claims";
import { hashPassword } from "@/lib/auth/password";
import { accountRoute, fail, withUserSession } from "@/lib/auth/respond";
import { getViewer } from "@/lib/auth/viewer";
import { safeDisplayName } from "@/lib/race/privacy";

/** Requests to be connected to a swimmer: this parent's own, and all of them for admins. */
async function openClaims(userId: number, isAdmin: boolean) {
  const rows = (
    await prisma.swimmerRequest.findMany({
      where: { status: { startsWith: isAdmin ? CLAIM_PREFIX : `${CLAIM_PREFIX}${userId}:` } },
      orderBy: { requestedAt: "asc" },
    })
  ).flatMap((row) => {
    const claim = parseClaim(row.status);
    return claim ? [{ ...claim, id: row.id, typed: `${row.firstName} ${row.lastName}` }] : [];
  });
  if (!rows.length) return { waiting: [], approvals: [] };
  const [users, swimmers] = await Promise.all([
    isAdmin
      ? prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, email: true } })
      : [],
    prisma.swimmer.findMany({
      where: { id: { in: rows.map((r) => r.swimmerId) } },
      select: { id: true, firstName: true, lastName: true, _count: { select: { times: true } } },
    }),
  ]);
  const swimmerOf = (id: number) => swimmers.find((s) => s.id === id);
  return {
    // Until it's approved the parent sees the public name only.
    waiting: rows
      .filter((r) => r.userId === userId)
      .flatMap((r) => {
        const s = swimmerOf(r.swimmerId);
        return s ? [{ id: r.id, displayName: safeDisplayName(s.firstName, s.lastName) }] : [];
      }),
    approvals: isAdmin
      ? rows.flatMap((r) => {
          const s = swimmerOf(r.swimmerId);
          const email = users.find((u) => u.id === r.userId)?.email;
          return s && email
            ? [{ id: r.id, email, typed: r.typed, swimmer: `${s.firstName} ${s.lastName}`, times: s._count.times }]
            : [];
        })
      : [],
  };
}

/** The signed-in parent, their swimmers, and (for admins) swimmers nobody manages yet. */
export async function GET(request: NextRequest) {
  return accountRoute(async () => {
    const viewer = await getViewer(request.cookies);
    if (!viewer.user) return fail(401, "Sign in first.");
    const guardians = await prisma.guardian.findMany({
      where: { userId: viewer.user.id },
      select: {
        swimmer: {
          select: { id: true, firstName: true, lastName: true, _count: { select: { times: true, guardians: true } } },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    const unclaimed = viewer.user.isAdmin
      ? await prisma.swimmer.findMany({
          where: { guardians: { none: {} } },
          select: { id: true, firstName: true, lastName: true, _count: { select: { times: true } } },
          orderBy: { firstName: "asc" },
        })
      : [];
    const claims = await openClaims(viewer.user.id, viewer.user.isAdmin);
    return NextResponse.json({
      ...claims,
      email: viewer.user.email,
      isAdmin: viewer.user.isAdmin,
      swimmers: guardians.map(({ swimmer }) => ({
        id: swimmer.id,
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        times: swimmer._count.times,
        parents: swimmer._count.guardians,
      })),
      unclaimed: unclaimed.map((s) => ({ id: s.id, firstName: s.firstName, lastName: s.lastName, times: s._count.times })),
    });
  });
}

/** Create an account: { email, password }. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as { email?: unknown; password?: unknown };
    const email = normalizeEmail(body.email);
    if (!email) return fail(400, "Enter a real email address.");
    const problem = passwordProblem(body.password);
    if (problem) return fail(400, problem);
    try {
      const user = await prisma.user.create({
        data: { email, passwordHash: await hashPassword(body.password as string) },
        select: { id: true },
      });
      return withUserSession(NextResponse.json({ ok: true }), user.id);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return fail(409, "There's already an account with that email. Sign in instead.");
      }
      throw error;
    }
  });
}
