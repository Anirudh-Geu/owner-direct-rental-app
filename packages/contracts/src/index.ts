import { z } from 'zod';

export const userRoles = ['seeker', 'owner', 'pg_manager', 'moderator', 'administrator'] as const;
export const UserRoleSchema = z.enum(userRoles);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const selfSelectableRoles = ['seeker', 'owner', 'pg_manager'] as const;
export const SelfSelectableRoleSchema = z.enum(selfSelectableRoles);
export type SelfSelectableRole = z.infer<typeof SelfSelectableRoleSchema>;

export const LocaleSchema = z.enum(['en', 'hi']);
export type Locale = z.infer<typeof LocaleSchema>;

export const ConsentTypeSchema = z.enum(['terms', 'privacy', 'marketing', 'age']);
export type ConsentType = z.infer<typeof ConsentTypeSchema>;

export const ErrorCodeSchema = z.enum([
  'AUTH_REQUIRED',
  'TOKEN_INVALID',
  'AGE_DECLARATION_REQUIRED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'RATE_LIMITED',
  'IDEMPOTENCY_CONFLICT',
  'STATE_CONFLICT',
  'INTERNAL_ERROR'
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const HealthDataSchema = z.object({ status: z.literal('ok'), version: z.string().min(1) });
export const CorrelationIdSchema = z.string().uuid();
export const ApiSuccessSchema = <T extends z.ZodType>(data: T) =>
  z.object({ ok: z.literal(true), data, meta: z.object({ correlationId: CorrelationIdSchema }).optional() });
export const ApiErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
    correlationId: CorrelationIdSchema
  })
});

export const DeviceSchema = z.object({
  deviceId: z.string().trim().min(6).max(128),
  platform: z.enum(['android', 'ios', 'web', 'unknown']),
  pushToken: z.string().trim().max(256).optional()
});

export const OtpStartRequestSchema = z.object({
  phoneNumber: z.string().trim().regex(/^\+[1-9]\d{7,14}$/),
  device: DeviceSchema
});

export const OtpStartResponseSchema = z.object({
  requestId: z.string().min(12),
  resendAvailableAt: z.string().datetime(),
  fictionalTestNumber: z.boolean()
});

export const SessionRequestSchema = z.object({
  language: LocaleSchema.optional(),
  device: DeviceSchema,
  activeRole: SelfSelectableRoleSchema.optional()
});

export const UserDtoSchema = z.object({
  id: z.string(),
  phoneMasked: z.string().optional(),
  phoneVerified: z.boolean(),
  roles: z.array(UserRoleSchema),
  activeRole: SelfSelectableRoleSchema,
  language: LocaleSchema,
  displayName: z.string().optional(),
  age18Declared: z.boolean(),
  status: z.enum(['active', 'warned', 'suspended', 'banned', 'deletion_pending', 'deleted']),
  memberSince: z.string().datetime()
});
export type UserDto = z.infer<typeof UserDtoSchema>;

export const ConsentRecordDtoSchema = z.object({
  id: z.string(),
  consentType: ConsentTypeSchema,
  version: z.string(),
  granted: z.boolean(),
  recordedAt: z.string().datetime(),
  language: LocaleSchema,
  source: z.enum(['mobile_onboarding', 'mobile_settings', 'api'])
});
export type ConsentRecordDto = z.infer<typeof ConsentRecordDtoSchema>;

export const ProfilePatchSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  language: LocaleSchema.optional(),
  seekerProfile: z.object({ preferredCities: z.array(z.string().trim().min(1).max(80)).max(10).optional() }).optional(),
  ownerProfile: z
    .object({
      businessName: z.string().trim().min(1).max(120).optional(),
      managerName: z.string().trim().min(1).max(80).optional()
    })
    .optional()
});

export const PreferencesPatchSchema = z.object({
  marketingConsent: z.boolean().optional(),
  analyticsOptIn: z.boolean().optional(),
  language: LocaleSchema.optional()
});

export const RoleSwitchRequestSchema = z.object({ activeRole: SelfSelectableRoleSchema });
export const AgeDeclarationRequestSchema = z.object({ confirmed18: z.literal(true), consentVersion: z.string().min(1).max(40) });
export const ConsentRequestSchema = z.object({
  consentType: ConsentTypeSchema,
  version: z.string().min(1).max(40),
  granted: z.boolean(),
  language: LocaleSchema,
  source: z.enum(['mobile_onboarding', 'mobile_settings', 'api'])
});
export const DeleteAccountRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  confirmationCode: z.literal('DELETE')
});

export interface OtpProvider {
  startPhoneVerification(input: { phoneNumber: string; deviceId: string }): Promise<{ requestId: string; resendAvailableAt: string }>;
  verifyIdentityToken(token: string): Promise<{ subject: string; phoneVerified: boolean }>;
}
export interface MapProvider {
  geocode(query: string): Promise<readonly { latitude: number; longitude: number }[]>;
}
export interface MediaProvider {
  createSignedPhotoUpload(input: { mimeType: string; sizeBytes: number }): Promise<{ uploadUrl: string; expiresAt: string }>;
}
export interface AnalyticsProvider {
  track(event: { name: string; properties: Readonly<Record<string, string | number | boolean>> }): Promise<void>;
}
export interface CrashReporter {
  capture(error: Error, context: Readonly<Record<string, string>>): void;
}
