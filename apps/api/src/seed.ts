/**
 * Creates the first super admin. Roles and the provider catalogue are synced by the API at start-up.
 * Usage: ADMIN_EMAIL=you@example.com ADMIN_NAME="Your Name" ADMIN_PASSWORD='…' pnpm --filter @infraops/api db:seed  (production: docker compose run --rm api node dist/seed.js)
 * The password is read from the environment; set it with `read -rs ADMIN_PASSWORD; export ADMIN_PASSWORD` to keep it out of shell history.
 */
import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword, validatePasswordPolicy } from './auth/auth.service.js';
import { ROLES } from './auth/permissions.js';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.ADMIN_EMAIL?.toLowerCase();
  const name = process.env.ADMIN_NAME ?? 'Administrator';
  const password = process.env.ADMIN_PASSWORD;
  for (const r of ROLES) {
    await prisma.role.upsert({ where: { key: r.key }, create: { key: r.key, name: r.name, permissions: r.permissions }, update: { name: r.name, permissions: r.permissions } });
  }
  if (!email || !password) {
    console.log('Roles synced. Set ADMIN_EMAIL and ADMIN_PASSWORD to create the first super admin.');
    return;
  }
  validatePasswordPolicy(password);
  if (await prisma.user.findUnique({ where: { email } })) {
    console.log(`${email} already exists; nothing to do.`);
    return;
  }
  const role = await prisma.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
  await prisma.user.create({ data: { email, name, passwordHash: await hashPassword(password), roles: { create: [{ roleId: role.id }] } } });
  console.log(`Created super admin ${email}. Sign in and enrol MFA on first login.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
