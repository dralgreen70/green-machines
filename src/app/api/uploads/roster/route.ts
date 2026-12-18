import { NextRequest, NextResponse } from "next/server";
import { canUpload } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

/** The swimmers an upload can add times to. Full names, for matching against the file. */
export async function GET(request: NextRequest) {
  if (!canUpload(request.cookies)) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const swimmers = await prisma.swimmer.findMany({
    select: { id: true, firstName: true, lastName: true },
    orderBy: { firstName: "asc" },
  });
  return NextResponse.json({ swimmers });
}
