import { afterEach, describe, expect, it } from 'vitest';
import { config, resetConfigForTests } from '../src/config.js';
import { resolveAccess, ROLES } from '../src/auth/permissions.js';

const superAdmin = ROLES.filter((r) => r.key === 'super_admin');
const saved = { NODE_ENV: process.env.NODE_ENV, DEV_SKIP_MFA: process.env.DEV_SKIP_MFA, KEK_PATH: process.env.KEK_PATH };

afterEach(() => {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetConfigForTests();
});

describe('DEV_SKIP_MFA', () => {
  it('requires MFA for admin roles by default', () => {
    delete process.env.DEV_SKIP_MFA;
    resetConfigForTests();
    expect(resolveAccess(superAdmin, []).requiresMfa).toBe(true);
  });

  it('skips the MFA requirement in development when set', () => {
    process.env.NODE_ENV = 'development';
    process.env.DEV_SKIP_MFA = 'true';
    resetConfigForTests();
    expect(resolveAccess(superAdmin, []).requiresMfa).toBe(false);
  });

  it('refuses to start in production with it set', () => {
    process.env.NODE_ENV = 'production';
    process.env.KEK_PATH = '/tmp/kek';
    process.env.DEV_SKIP_MFA = 'true';
    resetConfigForTests();
    expect(() => config()).toThrow(/DEV_SKIP_MFA/);
  });
});
