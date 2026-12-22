-- Favorites: swimmers an account follows. Following gives no control over the profile.
-- Safe to run more than once. Apply from GitHub: Actions > Apply database updates.

CREATE TABLE IF NOT EXISTS "Favorite" (
    "userId" INTEGER NOT NULL,
    "swimmerId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("userId", "swimmerId"),
    CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Favorite_swimmerId_fkey" FOREIGN KEY ("swimmerId") REFERENCES "Swimmer"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "Favorite_swimmerId_idx" ON "Favorite"("swimmerId");
