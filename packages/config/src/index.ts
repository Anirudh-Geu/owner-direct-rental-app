import { currentPublisherDeclaration } from '@rental/contracts';
import { z } from 'zod';

export const publisherDeclarationDefinitions = {
  [currentPublisherDeclaration.version]: currentPublisherDeclaration.text,
} as const;

export const defaultSafetyWarning =
  "Never pay rent, deposit, token money or booking charges before inspecting the property and confirming the person's authority.";

const booleanString = z.enum(['true', 'false']).transform((v) => v === 'true');
const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  );

export const environmentSchema = z
  .object({
    APP_ENV: z.enum(['development', 'test', 'staging', 'production']),
    APP_NAME: z.string().min(1),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    MONGODB_URI: z.string().min(1),
    CORS_ORIGINS: z.string().transform((v) =>
      v
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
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
    LISTING_DECLARATION_VERSION: z.string().min(1).default('listing-declaration-2026-09-17'),
    LISTING_DECLARATION_TEXT: z
      .string()
      .min(1)
      .default(publisherDeclarationDefinitions['listing-declaration-2026-09-17']),
    SAFETY_WARNING_TEXT: z.string().min(1).max(500).default(defaultSafetyWarning),
    LISTING_FINGERPRINT_PEPPER: z.string().optional(),
    ACCOUNT_DELETION_RETENTION_DAYS: z.coerce.number().int().min(1).max(30).default(30),
    OTP_WINDOW_MS: z.coerce.number().positive().default(600000),
    OTP_RESEND_COOLDOWN_MS: z.coerce.number().positive().default(30000),
    OTP_PHONE_MAX_PER_WINDOW: z.coerce.number().int().positive().default(5),
    OTP_DEVICE_MAX_PER_WINDOW: z.coerce.number().int().positive().default(8),
    OTP_IP_MAX_PER_WINDOW: z.coerce.number().int().positive().default(20),
    OTP_LOCKOUT_MS: z.coerce.number().positive().default(900000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    RATE_LIMIT_WINDOW_MS: z.coerce.number().positive().default(60000),
    RATE_LIMIT_MAX: z.coerce.number().positive().default(100),
    CLOUDINARY_CLOUD_NAME: z.string().optional(),
    CLOUDINARY_API_KEY: z.string().optional(),
    CLOUDINARY_API_SECRET: z.string().optional(),
    CLOUDINARY_UPLOAD_FOLDER: z.string().trim().min(1).default('rental-marketplace'),
    CLOUDINARY_SIGNATURE_TTL_SECONDS: z.coerce.number().int().min(60).max(900).default(300),
    MEDIA_LOCAL_STORAGE_DIR: z.string().trim().min(1).default('.local-media'),
    MEDIA_MAX_BYTES: z.coerce.number().int().min(1).max(20_000_000).default(8_000_000),
    MEDIA_MAX_PHOTOS_PER_LISTING: z.coerce.number().int().min(1).max(40).default(12),
  })
  .superRefine((v, ctx) => {
    if (v.APP_ENV === 'production' && (v.AUTH_PROVIDER === 'development' || v.DEV_AUTH_ENABLED)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Development authentication is forbidden in production',
        path: ['AUTH_PROVIDER'],
      });
    }
    if (
      v.AUTH_PROVIDER === 'firebase' &&
      (!v.FIREBASE_PROJECT_ID || !v.FIREBASE_CLIENT_EMAIL || !v.FIREBASE_PRIVATE_KEY)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Firebase credentials are required',
        path: ['FIREBASE_PROJECT_ID'],
      });
    }
    if (v.APP_ENV === 'production' && !v.PHONE_HASH_PEPPER) {
      ctx.addIssue({
        code: 'custom',
        message: 'PHONE_HASH_PEPPER is required in production',
        path: ['PHONE_HASH_PEPPER'],
      });
    }
    const declarationText =
      publisherDeclarationDefinitions[
        v.LISTING_DECLARATION_VERSION as keyof typeof publisherDeclarationDefinitions
      ];
    if (!declarationText || declarationText !== v.LISTING_DECLARATION_TEXT) {
      ctx.addIssue({
        code: 'custom',
        message:
          'LISTING_DECLARATION_VERSION and LISTING_DECLARATION_TEXT must match an approved declaration definition',
        path: ['LISTING_DECLARATION_VERSION'],
      });
    }
    if ((v.APP_ENV === 'production' || v.APP_ENV === 'staging') && !v.LISTING_FINGERPRINT_PEPPER) {
      ctx.addIssue({
        code: 'custom',
        message: 'LISTING_FINGERPRINT_PEPPER is required in staging and production',
        path: ['LISTING_FINGERPRINT_PEPPER'],
      });
    }
    if (
      (v.APP_ENV === 'production' || v.APP_ENV === 'staging') &&
      (!v.CLOUDINARY_CLOUD_NAME || !v.CLOUDINARY_API_KEY || !v.CLOUDINARY_API_SECRET)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: 'Cloudinary configuration is required in staging and production',
        path: ['CLOUDINARY_CLOUD_NAME'],
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;
export const parseEnvironment = (input: NodeJS.ProcessEnv): Environment =>
  environmentSchema.parse(input);
