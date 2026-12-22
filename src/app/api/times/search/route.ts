import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { safeDisplayName } from "@/lib/race/privacy";

export async function GET(request: NextRequest) {
  try {
    const name = request.nextUrl.searchParams.get("name");
    if (!name) {
      return NextResponse.json(
        { error: "Name query parameter is required" },
        { status: 400 }
      );
    }

    const swimmers = await prisma.swimmer.findMany({
      // Not last names: a match would confirm the name we keep private.
      where: { firstName: { contains: name } },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        times: {
          orderBy: { date: "desc" },
          include: {
            splits: { orderBy: { distance: "asc" } },
          },
        },
      },
    });

    return NextResponse.json(
      swimmers.map(({ id, firstName, lastName, times }) => ({
        id,
        displayName: safeDisplayName(firstName, lastName),
        times,
      }))
    );
  } catch (error) {
    console.error("Error searching times:", error);
    return NextResponse.json(
      { error: "Failed to search times" },
      { status: 500 }
    );
  }
}
