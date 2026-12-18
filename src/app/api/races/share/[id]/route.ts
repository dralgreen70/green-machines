import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sanitizeShare } from "@/lib/race/share";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const row = await prisma.raceShare.findUnique({ where: { id } });
    if (!row) {
      return NextResponse.json({ error: "That race link was not found." }, { status: 404 });
    }
    const setup = sanitizeShare(JSON.parse(row.payload) as unknown);
    if ("error" in setup) {
      return NextResponse.json({ error: setup.error }, { status: 500 });
    }
    return NextResponse.json(setup);
  } catch (error) {
    console.error("Race share lookup failed", error);
    return NextResponse.json(
      { error: "Share storage is unavailable." },
      { status: 503 }
    );
  }
}
