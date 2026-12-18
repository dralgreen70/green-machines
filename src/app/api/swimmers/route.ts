import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { normalizeVisibility, profileIsMinor, safeDisplayName } from "@/lib/race/privacy";

const baseSelect = {
  id: true,
  firstName: true,
  lastName: true,
  usaSwimmingId: true,
  _count: { select: { times: true } },
} as const;

export async function GET() {
  try {
    try {
      const swimmers = await prisma.swimmer.findMany({
        orderBy: { firstName: "asc" },
        select: {
          ...baseSelect,
          isMinor: true,
          visibility: true,
          dateOfBirth: true,
        },
      });
      return NextResponse.json(swimmers.map(present));
    } catch (error) {
      console.error("Swimmer privacy columns unavailable, using private defaults", error);
      const swimmers = await prisma.swimmer.findMany({
        orderBy: { firstName: "asc" },
        select: baseSelect,
      });
      return NextResponse.json(
        swimmers.map((swimmer) =>
          present({
            ...swimmer,
            isMinor: true,
            visibility: "private",
            dateOfBirth: null,
          })
        )
      );
    }
  } catch (error) {
    console.error("Error fetching swimmers:", error);
    return NextResponse.json({ error: "Failed to fetch swimmers" }, { status: 500 });
  }
}

function present(swimmer: {
  id: number;
  firstName: string;
  lastName: string;
  usaSwimmingId: string | null;
  isMinor: boolean;
  visibility: string;
  dateOfBirth: Date | null;
  _count: { times: number };
}) {
  const isMinor = profileIsMinor(swimmer);
  const visibility = normalizeVisibility(swimmer.visibility);
  return {
    id: swimmer.id,
    firstName: swimmer.firstName,
    lastName: swimmer.lastName,
    usaSwimmingId: swimmer.usaSwimmingId,
    isMinor,
    visibility,
    displayName: safeDisplayName(swimmer.firstName, swimmer.lastName),
    _count: swimmer._count,
  };
}
