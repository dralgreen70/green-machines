-- When we last emailed an account, so nobody can be flooded. Holds no addresses or text.
-- Safe to run more than once. Apply from GitHub: Actions > Apply database updates.

CREATE TABLE IF NOT EXISTS "EmailLog" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EmailLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "EmailLog_userId_kind_sentAt_idx" ON "EmailLog"("userId", "kind", "sentAt");
