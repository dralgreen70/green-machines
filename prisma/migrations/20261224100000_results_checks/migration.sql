-- Keeping times current: teams per swimmer, results waiting for a yes, files already read, and each check.
-- New tables only; nothing existing changes. Until they exist the sync reads every file, as before.
-- Safe to run more than once. Apply from GitHub: Actions > Apply database updates.

CREATE TABLE IF NOT EXISTS "SwimmerSource" (
    "swimmerId" INTEGER NOT NULL,
    "clubs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "aliases" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SwimmerSource_pkey" PRIMARY KEY ("swimmerId"),
    CONSTRAINT "SwimmerSource_swimmerId_fkey" FOREIGN KEY ("swimmerId") REFERENCES "Swimmer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "SourceRead" (
    "swimmerId" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SourceRead_pkey" PRIMARY KEY ("swimmerId", "source"),
    CONSTRAINT "SourceRead_swimmerId_fkey" FOREIGN KEY ("swimmerId") REFERENCES "Swimmer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "HeldMatch" (
    "id" SERIAL NOT NULL,
    "swimmerId" INTEGER NOT NULL,
    "team" TEXT NOT NULL,
    "meetName" TEXT NOT NULL,
    "meetDate" TIMESTAMP(3) NOT NULL,
    "swims" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HeldMatch_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "HeldMatch_swimmerId_fkey" FOREIGN KEY ("swimmerId") REFERENCES "Swimmer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "HeldMatch_swimmerId_team_meetName_key" ON "HeldMatch"("swimmerId", "team", "meetName");

CREATE TABLE IF NOT EXISTS "SyncFile" (
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncFile_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "SyncRun" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "filesRead" INTEGER NOT NULL DEFAULT 0,
    "added" INTEGER NOT NULL DEFAULT 0,
    "finishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SyncRun_source_finishedAt_idx" ON "SyncRun"("source", "finishedAt");
