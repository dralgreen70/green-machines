import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { syncStatus } from "@/lib/sync/status";
import { ADMIN_COOKIE, verifySession } from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  if (!verifySession(request.cookies.get(ADMIN_COOKIE)?.value, "admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const swimmers = await prisma.swimmer
      .findMany({
        include: { _count: { select: { times: true } } },
        orderBy: { firstName: "asc" },
      })
      .catch(() =>
        prisma.swimmer.findMany({
          select: {
            id: true,
            firstName: true,
            lastName: true,
            usaSwimmingId: true,
            _count: { select: { times: true } },
          },
          orderBy: { firstName: "asc" },
        })
      );
    const [requests, lastTime, sync] = await Promise.all([
      prisma.swimmerRequest.findMany({
        orderBy: { requestedAt: "desc" },
      }),
      prisma.swimTime.findFirst({
        orderBy: { date: "desc" },
        select: { date: true },
      }),
      syncStatus(),
    ]);

    const pending = requests.filter((r) => r.status === "pending");
    const synced = requests.filter((r) => r.status === "synced");
    const failed = requests.filter((r) => r.status === "failed");

    return NextResponse.json({
      swimmers,
      requests: { pending, synced, failed },
      lastSyncDate: lastTime?.date || null,
      sync,
    });
  } catch (error) {
    console.error("Admin data error:", error);
    return NextResponse.json(
      { error: "Failed to fetch admin data" },
      { status: 500 }
    );
  }
}
