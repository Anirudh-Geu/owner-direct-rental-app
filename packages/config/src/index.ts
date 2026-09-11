import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((v) => v === 'true');
const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
  );

export const environmentSchema = z
  .object({
    APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
    APP_NAME: z.string().min(1),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    MONGODB_URI: z.string().min(1),
    CORS_ORIGINS: z.string().transform((v) => v.split(',').map((x) => x.trim()).filter(Boolean)),
    AUTH_PROVIDER: z.enum(['firebase', 'development']),
    DEV_AUTH_ENABLED: booleanString.default(false),
    FIREBASE_PROJECT_ID: z.string().optional(),
    FIREBASE_CLIENT_EMAIL: z.string().optional(),
    FIREBASE_PRIVATE_KEY: z.string().optional(),
    FIREBASE_FICTIONAL_TEST_NUMBERS: csv,
    PHONE_HASH_PEPPER: z.string().optional(),
    LEGAL_TERMS_VERSION: z.string().min(1).default('terms-2026-09-05-draft'),
    LEGAL_PRIVACY_VERSION: z.string().min(1).default('privacy-2026-09-05-draft'),
    LEGAL_AGE_VERSION: z.string().min(1).default('age-2026-09-05-draft'),
    ACCOUNT_DELETION_RETENTION_DAYS: z.coerce.number().int().min(1).max(30).default(30),
    OTP_WINDOW_MS: z.coerce.number().positive().default(600000),
    OTP_RESEND_COOLDOWN_MS: z.coerce.number().positive().default(30000),
    OTP_PHONE_MAX_PER_WINDOW: z.coerce.number().int().positive().default(5),
    OTP_DEVICE_MAX_PER_WINDOW: z.coerce.number().int().positive().default(8),
    OTP_IP_MAX_PER_WINDOW: z.coerce.number().int().positive().default(20),
    OTP_LOCKOUT_MS: z.coerce.number().positive().default(900000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(60000),
    RATE_LIMIT_MAX: z.coerce.number().positive().default(100)
  })
  .superRefine((v, ctx) => {
    if (v.APP_ENV === 'production' && (v.AUTH_PROVIDER === 'development' || v.DEV_AUTH_ENABLED)) {
      ctx.addIssue({ code: 'custom', message: 'Development authentication is forbidden in production', path: ['AUTH_PROVIDER'] });
    }
    if (v.AUTH_PROVIDER === 'firebase' && (!v.FIREBASE_PROJECT_ID || !v.FIREBASE_CLIENT_EMAIL || !v.FIREBASE_PRIVATE_KEY)) {
      ctx.addIssue({ code: 'custom', message: 'Firebase credentials are required', path: ['FIREBASE_PROJECT_ID'] });
    }
    if (v.APP_ENV === 'production' && !v.PHONE_HASH_PEPPER) {
      ctx.addIssue({ code: 'custom', message: 'PHONE_HASH_PEPPER is required in production', path: ['PHONE_HASH_PEPPER'] });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;
export const parseEnvironment = (input: NodeJS.ProcessEnv): Environment => environmentSchema.parse(input);
