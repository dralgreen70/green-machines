import { readDatabaseUrlFromEnv } from "./database-url";

const databaseUrl = readDatabaseUrlFromEnv();

if (!databaseUrl.ok) {
  console.error(databaseUrl.message);
  process.exit(1);
}

console.log(
  `DATABASE_URL uses the ${databaseUrl.protocol}:// protocol.`
);
