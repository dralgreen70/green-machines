-- New-PB emails: who has them off, and which PB each account has been told about.
-- New tables only; nothing existing changes. No row in EmailPreference means emails are on.
-- Safe to run more than once. Apply from GitHub: Actions > Apply database updates.

CREATE TABLE IF NOT EXISTS "EmailPreference" (
    "userId" INTEGER NOT NULL,
    "pbRecaps" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailPreference_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "EmailPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "PbRecap" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "swimmerId" INTEGER NOT NULL,
    "swimTimeId" INTEGER NOT NULL,
    "eventName" TEXT NOT NULL,
    "hundredths" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "claim" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    CONSTRAINT "PbRecap_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PbRecap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PbRecap_swimmerId_fkey" FOREIGN KEY ("swimmerId") REFERENCES "Swimmer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- The same PB can never be queued, so never emailed, twice for one account.
CREATE UNIQUE INDEX IF NOT EXISTS "PbRecap_userId_swimmerId_eventName_hundredths_key" ON "PbRecap"("userId", "swimmerId", "eventName", "hundredths");
CREATE INDEX IF NOT EXISTS "PbRecap_status_userId_idx" ON "PbRecap"("status", "userId");
