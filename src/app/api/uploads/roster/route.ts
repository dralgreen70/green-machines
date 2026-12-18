import { NextRequest, NextResponse } from "next/server";
import { canUpload } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { getViewer, swimmerScope } from "@/lib/auth/viewer";

/**
 * The swimmers this visitor can add times to: their own family's, or all of
 * them with the old family code or admin password. Full names, for matching
 * against the file.
 */
export async function GET(request: NextRequest) {
  if (!canUpload(request.cookies)) return NextResponse.json({ error: "Sign in to upload." }, { status: 401 });
  const scope = await swimmerScope(await getViewer(request.cookies));
  const swimmers = await prisma.swimmer.findMany({
    where: scope === "all" ? {} : { id: { in: scope } },
    select: { id: true, firstName: true, lastName: true },
    orderBy: { firstName: "asc" },
  });
  return NextResponse.json({ swimmers });
}
