import { NextRequest, NextResponse } from "next/server";
import { canUpload } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { getViewer, inScope, isMissingTable, swimmerScope } from "@/lib/auth/viewer";
import { queuePbRecaps } from "@/lib/pb/queue";
import { meetsFor } from "@/lib/recap/recap";
import { planUpload, validateUploadSwim, type UploadSwim } from "@/lib/uploads/plan";

const MAX_SWIMS = 300;

/**
 * Preview (commit: false) or import (commit: true) one swimmer's swims from a
 * results file. The browser only ever sends swims of roster swimmers.
 */
export async function POST(request: NextRequest) {
  if (!canUpload(request.cookies)) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const body = (await request.json().catch(() => null)) as
    | { swimmerId?: unknown; swims?: unknown; commit?: unknown }
    | null;
  const swimmerId = Number(body?.swimmerId);
  if (!Number.isInteger(swimmerId) || swimmerId <= 0) {
    return NextResponse.json({ error: "Pick a swimmer." }, { status: 400 });
  }
  if (!Array.isArray(body?.swims) || body.swims.length === 0) {
    return NextResponse.json({ error: "No swims to import." }, { status: 400 });
  }
  if (body.swims.length > MAX_SWIMS) {
    return NextResponse.json({ error: `That's more than ${MAX_SWIMS} swims for one swimmer.` }, { status: 400 });
  }
  const swims: UploadSwim[] = [];
  const rejected: string[] = [];
  body.swims.forEach((raw, i) => {
    const result = validateUploadSwim(raw);
    if (typeof result === "string") rejected.push(`Row ${i + 1}: ${result}`);
    else swims.push(result);
  });

  const scope = await swimmerScope(await getViewer(request.cookies));
  const swimmer = inScope(scope, swimmerId)
    ? await prisma.swimmer.findUnique({ where: { id: swimmerId }, select: { id: true } })
    : null;
  if (!swimmer) return NextResponse.json({ error: "That swimmer isn't in your family." }, { status: 404 });

  const loadExisting = () =>
    prisma.swimTime.findMany({
      where: { swimmerId },
      select: {
        id: true,
        eventName: true,
        timeInSeconds: true,
        date: true,
        meetName: true,
        course: true,
        splits: { select: { distance: true, splitTime: true, cumulativeSplitTime: true }, orderBy: { distance: "asc" } },
      },
    });
  const existing = await loadExisting();
  const plan = planUpload(
    swims,
    existing.map((t) => ({ ...t, date: t.date.toISOString(), splitCount: t.splits.length }))
  );

  if (body.commit !== true) {
    return NextResponse.json({ plan, rejected });
  }

  const created: number[] = [];
  let splitsAdded = 0;
  await prisma.$transaction(async (tx) => {
    for (const swim of plan) {
      const splitRows = (swimTimeId: number) =>
        swim.splits.map((s) => ({ swimTimeId, distance: s.distance, splitTime: s.splitTime, cumulativeSplitTime: s.cumulativeSplitTime }));
      if (swim.status === "new") {
        const row = await tx.swimTime.upsert({
          where: {
            swimmerId_eventName_date_meetName: {
              swimmerId,
              eventName: swim.eventName,
              // Noon UTC keeps the calendar day the same in every US time zone.
              date: new Date(`${swim.date}T12:00:00.000Z`),
              meetName: swim.meetName,
            },
          },
          update: {},
          create: {
            swimmerId,
            eventName: swim.eventName,
            timeInSeconds: swim.timeInSeconds,
            date: new Date(`${swim.date}T12:00:00.000Z`),
            meetName: swim.meetName,
            course: swim.course,
          },
        });
        created.push(row.id);
        if (swim.splits.length) {
          await tx.swimSplit.createMany({ data: splitRows(row.id) });
          splitsAdded += 1;
        }
      } else if (swim.status === "adds-splits" && swim.existingId != null) {
        await tx.swimSplit.createMany({ data: splitRows(swim.existingId) });
        splitsAdded += 1;
      }
    }
  });

  // Tell the family about new bests, the same as when the sync finds them.
  // The times are already saved, so a problem here is only logged.
  await queuePbRecaps(prisma, swimmerId, created).catch((error) => {
    if (!isMissingTable(error)) console.error("Couldn't queue PB emails", error);
  });

  // Point the family at the recap for the meet they just uploaded.
  const touched = new Set([...created, ...plan.map((p) => p.existingId).filter((id): id is number => id != null)]);
  const after = await loadExisting();
  const meets = meetsFor(after.map((t) => ({ ...t, date: t.date.toISOString() })));
  const recaps = meets
    .filter((m) => m.swims.some((s) => touched.has(s.time.id)))
    .map((m) => ({ slug: m.slug, meetName: m.meetName, href: `/recap/${swimmerId}/${m.slug}` }));

  return NextResponse.json({
    plan,
    rejected,
    added: created.length,
    splitsAdded,
    skipped: plan.filter((p) => p.status === "duplicate").length,
    recaps,
  });
}
