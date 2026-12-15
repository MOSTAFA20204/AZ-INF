import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';

/**
 * Integration tests run against a real Postgres. Each run creates its own new database on the server named by
 * TEST_DATABASE_URL (default: local dev server), applies the migrations, and drops only that database afterwards,
 * so no existing data is ever touched.
 */
const SERVER = process.env.TEST_DATABASE_URL ?? 'postgresql://infraops:infraops@localhost:5432/postgres';

export async function createTestDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `infraops_test_${randomBytes(4).toString('hex')}`;
  const url = new URL(SERVER);
  url.pathname = `/${name}`;
  const admin = new PrismaClient({ datasourceUrl: SERVER });
  await admin.$executeRawUnsafe(`CREATE DATABASE ${name}`);
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: 'pipe' });
  return {
    url: url.toString(),
    drop: async () => {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await admin.$disconnect();
    },
  };
}
