import { NextRequest, NextResponse } from "next/server";
import { safeEqual } from "@/lib/auth/session";
import { sendPbRecaps } from "@/lib/pb/send";
import { emailOrigin } from "@/lib/site";

export const maxDuration = 60;

/**
 * Sends queued PB emails. Vercel calls this once a day (vercel.json) with
 * CRON_SECRET; without that setting nobody can, and nothing is sent.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(given, `Bearer ${secret}`)) return NextResponse.json({ error: "Not allowed." }, { status: 401 });
  return NextResponse.json(await sendPbRecaps(emailOrigin(request.nextUrl.origin)));
}
