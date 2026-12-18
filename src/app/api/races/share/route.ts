import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sanitizeShare } from "@/lib/race/share";

export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const setup = sanitizeShare(body);
  if ("error" in setup) {
    return NextResponse.json({ error: setup.error }, { status: 400 });
  }
  if (!setup.lanes.length) {
    return NextResponse.json({ error: "Add at least one swim before sharing." }, { status: 400 });
  }
  try {
    const row = await prisma.raceShare.create({
      data: {
        title: setup.event,
        course: setup.course,
        eventName: setup.event,
        payload: JSON.stringify(setup),
      },
    });
    return NextResponse.json({ id: row.id });
  } catch (error) {
    console.error("Race share storage unavailable", error);
    return NextResponse.json(
      { error: "Share storage is unavailable. The studio will use a self-contained link." },
      { status: 503 }
    );
  }
}
