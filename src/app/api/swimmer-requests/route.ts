import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ADMIN_COOKIE, verifySession } from "@/lib/auth/session";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { firstName, lastName, usaSwimmingId } = body;

    if (!firstName || !lastName) {
      return NextResponse.json(
        { error: "First name and last name are required" },
        { status: 400 }
      );
    }

    await prisma.swimmerRequest.create({
      data: {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        usaSwimmingId: usaSwimmingId?.trim() || null,
        status: "pending",
      },
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("Error creating swimmer request:", error);
    return NextResponse.json(
      { error: "Failed to create swimmer request" },
      { status: 500 }
    );
  }
}

/** Requests carry children's full names, so only the site admin can list them. */
export async function GET(request: NextRequest) {
  if (!verifySession(request.cookies.get(ADMIN_COOKIE)?.value, "admin")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const requests = await prisma.swimmerRequest.findMany({
      orderBy: { requestedAt: "desc" },
    });
    return NextResponse.json(requests);
  } catch (error) {
    console.error("Error fetching swimmer requests:", error);
    return NextResponse.json(
      { error: "Failed to fetch swimmer requests" },
      { status: 500 }
    );
  }
}
