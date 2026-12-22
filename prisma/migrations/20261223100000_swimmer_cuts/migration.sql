-- Optional: which time standards a swimmer is chasing (girls/boys table and birth month).
-- Entered by the family, never shown to anyone else. New table only; nothing existing changes.
-- Safe to run more than once. Apply from GitHub: Actions > Apply database updates.

CREATE TABLE IF NOT EXISTS "SwimmerCuts" (
    "swimmerId" INTEGER NOT NULL,
    "cutTable" TEXT NOT NULL,
    "birthMonth" INTEGER NOT NULL,
    "birthYear" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SwimmerCuts_pkey" PRIMARY KEY ("swimmerId"),
    CONSTRAINT "SwimmerCuts_swimmerId_fkey" FOREIGN KEY ("swimmerId") REFERENCES "Swimmer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
