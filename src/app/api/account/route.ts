import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeEmail, passwordProblem } from "@/lib/auth/account";
import { CLAIM_PREFIX, parseClaim } from "@/lib/auth/claims";
import { oldEnough, UNDER_AGE_MESSAGE } from "@/lib/auth/age";
import { favoriteIds, hiddenSwimmers, swimmerCards } from "@/lib/auth/profiles";
import { cutProfiles } from "@/lib/auth/cuts";
import { hashPassword } from "@/lib/auth/password";
import { accountRoute, fail, withUserSession } from "@/lib/auth/respond";
import { pbEmailsOn } from "@/lib/pb/preferences";
import { resultsInfo } from "@/lib/auth/results";
import { getViewer } from "@/lib/auth/viewer";
import { safeDisplayName } from "@/lib/race/privacy";

/**
 * Requests to join a swimmer: this parent's own, and the ones they can answer
 * (for their own swimmers, or all of them for admins).
 */
async function openClaims(userId: number, isAdmin: boolean, mine: number[]) {
  const rows = (
    await prisma.swimmerRequest.findMany({
      where: isAdmin
        ? { status: { startsWith: CLAIM_PREFIX } }
        : {
            OR: [
              { status: { startsWith: `${CLAIM_PREFIX}${userId}:` } },
              ...mine.map((id) => ({ status: { startsWith: CLAIM_PREFIX, endsWith: `:${id}` } })),
            ],
          },
      orderBy: { requestedAt: "asc" },
    })
  ).flatMap((row) => {
    const claim = parseClaim(row.status);
    return claim ? [{ ...claim, id: row.id }] : [];
  });
  if (!rows.length) return { waiting: [], approvals: [] };
  const [users, swimmers] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, email: true } }),
    prisma.swimmer.findMany({
      where: { id: { in: rows.map((r) => r.swimmerId) } },
      select: { id: true, firstName: true, lastName: true },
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
    approvals: rows
      .filter((r) => r.userId !== userId && (isAdmin || mine.includes(r.swimmerId)))
      .flatMap((r) => {
          const s = swimmerOf(r.swimmerId);
          const email = users.find((u) => u.id === r.userId)?.email;
          return s && email
            ? [{ id: r.id, email, swimmer: `${s.firstName} ${s.lastName}`, mine: mine.includes(r.swimmerId) }]
            : [];
        }),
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
    const mine = new Set(guardians.map((g) => g.swimmer.id));
    const [hidden, followed] = await Promise.all([hiddenSwimmers(), favoriteIds(viewer.user.id)]);
    const favorites = followed && (await swimmerCards(followed.filter((id) => mine.has(id) || !hidden.has(id))));
    const cuts = await cutProfiles([...mine]);
    const results = await resultsInfo([...mine]);
    const claims = await openClaims(
      viewer.user.id,
      viewer.user.isAdmin,
      guardians.map((g) => g.swimmer.id)
    );
    return NextResponse.json({
      ...claims,
      favorites,
      pbEmails: await pbEmailsOn(viewer.user.id),
      email: viewer.user.email,
      isAdmin: viewer.user.isAdmin,
      swimmers: guardians.map(({ swimmer }) => ({
        id: swimmer.id,
        firstName: swimmer.firstName,
        lastName: swimmer.lastName,
        times: swimmer._count.times,
        managers: swimmer._count.guardians,
        cuts: cuts.get(swimmer.id) ?? null,
        results: results?.get(swimmer.id) ?? null,
        hidden: hidden.has(swimmer.id),
      })),
      unclaimed: unclaimed.map((s) => ({ id: s.id, firstName: s.firstName, lastName: s.lastName, times: s._count.times })),
    });
  });
}

/** Create an account: { email, password, birthMonth, birthYear }. The birth date is checked, never stored. */
export async function POST(request: NextRequest) {
  return accountRoute(async () => {
    const body = (await request.json().catch(() => ({}))) as {
      email?: unknown;
      password?: unknown;
      birthMonth?: unknown;
      birthYear?: unknown;
    };
    const ok = oldEnough(body.birthMonth, body.birthYear);
    if (ok == null) return fail(400, "Enter the month and year you were born.");
    if (!ok) return fail(403, UNDER_AGE_MESSAGE);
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
