-- Additive race-studio fields. Existing rows become private minors.
ALTER TABLE "Swimmer" ADD COLUMN IF NOT EXISTS "dateOfBirth" TIMESTAMP(3);
ALTER TABLE "Swimmer" ADD COLUMN IF NOT EXISTS "isMinor" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Swimmer" ADD COLUMN IF NOT EXISTS "visibility" TEXT NOT NULL DEFAULT 'private';

CREATE TABLE IF NOT EXISTS "RaceShare" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "course" TEXT NOT NULL,
    "eventName" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RaceShare_pkey" PRIMARY KEY ("id")
);
