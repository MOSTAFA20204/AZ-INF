import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  APP_URL: z.string().url().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  /** Path to a 32-byte key-encryption key (raw or base64). Required in production. */
  KEK_PATH: z.string().optional(),
  /** Base64 32-byte KEK for development/tests only. */
  KEK_BASE64: z.string().optional(),
  KEK_VERSION: z.coerce.number().int().default(1),
  BASE_CURRENCY: z.string().regex(/^[A-Z]{3}$/).default('USD'),
  DEFAULT_TIMEZONE: z.string().default('Africa/Cairo'),
  SESSION_TTL_HOURS: z.coerce.number().default(12),
  SESSION_IDLE_MINUTES: z.coerce.number().default(60),
  /** Local development only: skip the MFA requirement for admin roles. Refused when NODE_ENV=production. */
  DEV_SKIP_MFA: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | undefined;

export function config(): AppConfig {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    if (parsed.data.NODE_ENV === 'production' && !parsed.data.KEK_PATH) throw new Error('KEK_PATH is required in production');
    if (parsed.data.NODE_ENV === 'production' && parsed.data.DEV_SKIP_MFA) throw new Error('DEV_SKIP_MFA cannot be used in production');
    if (parsed.data.DEV_SKIP_MFA) console.warn('DEV_SKIP_MFA=true: MFA is not required for any role. Local development only.');
    cached = parsed.data;
  }
  return cached;
}

export function resetConfigForTests(): void {
  cached = undefined;
}
