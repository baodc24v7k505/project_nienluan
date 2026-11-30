const { spawnSync } = require('node:child_process');
require('dotenv').config();

function getDirectUrl() {
  const configured = process.env.DIRECT_URL?.trim();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (configured) return configured;
  if (!databaseUrl) throw new Error('DATABASE_URL is required');

  const url = new URL(databaseUrl);
  // Neon transaction-pooler URLs use a hostname segment ending in -pooler.
  // Prisma Migrate needs a session connection, so remove that segment only
  // for Prisma CLI commands. The application keeps using DATABASE_URL.
  url.hostname = url.hostname.replace('-pooler.', '.');
  return url.toString();
}

try {
  const directUrl = new URL(getDirectUrl());
  process.env.DIRECT_URL = directUrl.toString();
  const prismaCli = require.resolve('prisma/build/index.js');
  const result = spawnSync(
    process.execPath,
    [prismaCli, ...process.argv.slice(2)],
    { stdio: 'inherit', env: process.env },
  );
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} catch (error) {
  console.error(`Prisma CLI could not start: ${error.message}`);
  process.exitCode = 1;
}
