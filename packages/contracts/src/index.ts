import { z } from 'zod';

export const userRoles = ['seeker', 'owner', 'pg_manager', 'moderator', 'administrator'] as const;
export const UserRoleSchema = z.enum(userRoles);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const selfSelectableRoles = ['seeker', 'owner', 'pg_manager'] as const;
export const SelfSelectableRoleSchema = z.enum(selfSelectableRoles);
export type SelfSelectableRole = z.infer<typeof SelfSelectableRoleSchema>;

export const LocaleSchema = z.enum(['en', 'hi']);
export type Locale = z.infer<typeof LocaleSchema>;

export const ConsentTypeSchema = z.enum([
  'terms',
  'privacy',
  'marketing',
  'age',
  'listing_declaration',
]);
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
  'REQUEST_IN_PROGRESS',
  'VERSION_CONFLICT',
  'STATE_CONFLICT',
  'UPLOAD_REJECTED',
  'MEDIA_CONFIGURATION_ERROR',
  'BLOCKED',
  'SUSPENDED',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const HealthDataSchema = z.object({ status: z.literal('ok'), version: z.string().min(1) });
export const CorrelationIdSchema = z.string().uuid();
export const ApiSuccessSchema = <T extends z.ZodType>(data: T) =>
  z.object({
    ok: z.literal(true),
    data,
    meta: z.object({ correlationId: CorrelationIdSchema }).optional(),
  });
export const ApiErrorSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.unknown().optional(),
    correlationId: CorrelationIdSchema,
  }),
});

export const DeviceSchema = z.object({
  deviceId: z.string().trim().min(6).max(128),
  platform: z.enum(['android', 'ios', 'web', 'unknown']),
  pushToken: z.string().trim().max(256).optional(),
});

export const OtpStartRequestSchema = z.object({
  phoneNumber: z
    .string()
    .trim()
    .regex(/^\+[1-9]\d{7,14}$/),
  device: DeviceSchema,
});

export const OtpStartResponseSchema = z.object({
  requestId: z.string().min(12),
  resendAvailableAt: z.string().datetime(),
  fictionalTestNumber: z.boolean(),
});

export const SessionRequestSchema = z.object({
  language: LocaleSchema.optional(),
  device: DeviceSchema,
  activeRole: SelfSelectableRoleSchema.optional(),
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
  memberSince: z.string().datetime(),
});
export type UserDto = z.infer<typeof UserDtoSchema>;

export const ConsentRecordDtoSchema = z.object({
  id: z.string(),
  consentType: ConsentTypeSchema,
  version: z.string(),
  granted: z.boolean(),
  recordedAt: z.string().datetime(),
  language: LocaleSchema,
  source: z.enum(['mobile_onboarding', 'mobile_settings', 'api']),
});
export type ConsentRecordDto = z.infer<typeof ConsentRecordDtoSchema>;

export const ProfilePatchSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  language: LocaleSchema.optional(),
  seekerProfile: z
    .object({ preferredCities: z.array(z.string().trim().min(1).max(80)).max(10).optional() })
    .optional(),
  ownerProfile: z
    .object({
      businessName: z.string().trim().min(1).max(120).optional(),
      managerName: z.string().trim().min(1).max(80).optional(),
    })
    .optional(),
});

export const PreferencesPatchSchema = z.object({
  marketingConsent: z.boolean().optional(),
  analyticsOptIn: z.boolean().optional(),
  language: LocaleSchema.optional(),
});

export const RoleSwitchRequestSchema = z.object({ activeRole: SelfSelectableRoleSchema });
export const AgeDeclarationRequestSchema = z.object({
  confirmed18: z.literal(true),
  consentVersion: z.string().min(1).max(40),
});
export const ConsentRequestSchema = z.object({
  consentType: ConsentTypeSchema,
  version: z.string().min(1).max(40),
  granted: z.boolean(),
  language: LocaleSchema,
  source: z.enum(['mobile_onboarding', 'mobile_settings', 'api']),
});
export const DeleteAccountRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
  confirmationCode: z.literal('DELETE'),
});

export const listingCategories = [
  'pg_hostel_bed',
  'shared_room',
  'independent_room',
  'studio_1rk',
  'flat',
  'independent_house',
] as const;
export const ListingCategorySchema = z.enum(listingCategories);
export type ListingCategory = z.infer<typeof ListingCategorySchema>;

export const listingCategoryLabels: Record<ListingCategory, { en: string; hi: string }> = {
  pg_hostel_bed: { en: 'PG/hostel bed', hi: 'PG/hostel bed' },
  shared_room: { en: 'Shared room', hi: 'Shared room' },
  independent_room: { en: 'Independent room', hi: 'Independent room' },
  studio_1rk: { en: '1RK/studio', hi: '1RK/studio' },
  flat: { en: 'Flat', hi: 'Flat' },
  independent_house: { en: 'Independent house', hi: 'Independent house' },
};

export const PublisherRoleSchema = z.enum(['property_owner', 'pg_manager']);
export type PublisherRole = z.infer<typeof PublisherRoleSchema>;

export const listingStates = [
  'draft',
  'automated_check',
  'manual_review',
  'changes_required',
  'live',
  'paused',
  'occupied',
  'expired',
  'hidden',
  'suspended',
  'rejected',
] as const;
export const ListingStateSchema = z.enum(listingStates);
export type ListingState = z.infer<typeof ListingStateSchema>;

export const currentPublisherDeclaration = {
  version: 'listing-declaration-2026-09-17',
  text: 'I declare that I am at least 18 years old; I am the property owner or an authorized PG manager; I do not charge brokerage; the listing information is accurate to the best of my knowledge; I am authorized to advertise this accommodation; I am not submitting prohibited, misleading, discriminatory, fraudulent, or duplicate content; and I accept the current declaration and terms version.',
} as const;

export const PublisherDeclarationAcceptanceRequestSchema = z
  .object({
    version: z.number().int().min(1),
    declarationAccepted: z.literal(true),
    declarationTextVersion: z.string().min(1).max(80),
    termsAccepted: z.literal(true),
  })
  .strict();
export type PublisherDeclarationAcceptanceRequest = z.infer<
  typeof PublisherDeclarationAcceptanceRequestSchema
>;

export const AutomatedListingCheckReasonCodeSchema = z.enum([
  'required_fields_missing',
  'required_photos_missing',
  'duplicate_listing_signal',
  'repeated_submission_signal',
  'brokerage_language_detected',
  'prohibited_text_detected',
  'document_evidence_field_detected',
  'contact_info_in_text',
  'invalid_numeric_values',
  'inconsistent_category_details',
  'photo_metadata_issue',
]);
export type AutomatedListingCheckReasonCode = z.infer<typeof AutomatedListingCheckReasonCodeSchema>;

export const AutomatedListingCheckDecisionSchema = z.enum([
  'passed_publish',
  'manual_review',
  'changes_required',
]);
export type AutomatedListingCheckDecision = z.infer<typeof AutomatedListingCheckDecisionSchema>;

export const ListingSubmissionResultSchema = z
  .object({
    listingId: z.string(),
    status: ListingStateSchema,
    version: z.number().int().min(1),
    manualReviewRequired: z.boolean(),
    reasonCodes: z.array(AutomatedListingCheckReasonCodeSchema),
    messages: z.array(z.string().min(1)),
    checkRunId: z.string(),
    submittedAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type ListingSubmissionResult = z.infer<typeof ListingSubmissionResultSchema>;

export interface AutomatedListingCheckProvider {
  run(input: {
    listing: ListingRequiredFieldSource & {
      id: string;
      ownerId: string;
      version: number;
      status: ListingState;
    };
    media: readonly {
      id: string;
      guidedLabel?: GuidedPhotoLabel;
      width: number;
      height: number;
      bytes: number;
    }[];
    duplicateSignals: {
      exactFingerprintMatches: number;
      recentSubmissionAttemptsLastHour: number;
    };
  }): Promise<{
    decision: AutomatedListingCheckDecision;
    reasonCodes: AutomatedListingCheckReasonCode[];
    evidence: Record<string, unknown>;
    messages: string[];
  }>;
}

export const Phase3ADraftTransitionSchema = z.object({
  from: z.literal('draft'),
  to: z.literal('draft'),
});
export type Phase3ADraftTransition = z.infer<typeof Phase3ADraftTransitionSchema>;

export const IdempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);
export type IdempotencyKey = z.infer<typeof IdempotencyKeySchema>;

export const RupeesSchema = z.number().int().min(0).max(100_000_000);
export type Rupees = z.infer<typeof RupeesSchema>;

export const GeoPointSchema = z
  .object({
    latitude: z.number().min(6).max(38),
    longitude: z.number().min(68).max(98),
    precision: z.enum(['approximate', 'manual_area', 'provider_pin']).default('approximate'),
  })
  .strict();

export const IndianAddressSchema = z
  .object({
    addressLine1: z.string().trim().min(1).max(160).optional(),
    addressLine2: z.string().trim().min(1).max(160).optional(),
    landmarkText: z.string().trim().min(1).max(120).optional(),
    locality: z.string().trim().min(1).max(80).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    state: z.string().trim().min(1).max(80).optional(),
    postalCode: z
      .string()
      .trim()
      .regex(/^[1-9][0-9]{5}$/)
      .optional(),
  })
  .strict();

export const ListingLocationDraftSchema = z
  .object({
    address: IndianAddressSchema.optional(),
    publicLocationLabel: z.string().trim().min(1).max(120).optional(),
    publicLocationMode: z.enum(['locality_only', 'near_landmark', 'approximate_area']).optional(),
    approximateGeo: GeoPointSchema.optional(),
    neighborhoodNotes: z.string().trim().max(1000).optional(),
  })
  .strict();

export const RecurringChargeDraftSchema = z
  .object({
    label: z.string().trim().min(1).max(80),
    amountRupees: RupeesSchema,
  })
  .strict();

export const ListingCostDraftSchema = z
  .object({
    baseRentRupees: RupeesSchema.optional(),
    depositRupees: RupeesSchema.optional(),
    maintenanceRupees: RupeesSchema.optional(),
    mealChargeRupees: RupeesSchema.optional(),
    electricityMethod: z
      .enum(['included', 'metered', 'fixed', 'actuals', 'not_included'])
      .optional(),
    electricityFixedRupees: RupeesSchema.optional(),
    waterRupees: RupeesSchema.optional(),
    wifiRupees: RupeesSchema.optional(),
    otherRecurringCharges: z.array(RecurringChargeDraftSchema).max(12).optional(),
  })
  .strict();

const ListingAvailabilityDateSchema = z
  .string()
  .datetime()
  .refine((value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})T/.exec(value);
    if (!match) return false;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(value);
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, 'Availability date must be a valid calendar date');

export const ListingDetailsDraftSchema = z
  .object({
    furnishing: z.enum(['unfurnished', 'semi_furnished', 'furnished']).optional(),
    floor: z.number().int().min(-2).max(200).optional(),
    totalFloors: z.number().int().min(0).max(200).optional(),
    sizeSqFt: z.number().int().min(20).max(100_000).optional(),
    availabilityDate: ListingAvailabilityDateSchema.optional(),
    minimumStayMonths: z.number().int().min(0).max(120).optional(),
    noticePeriodDays: z.number().int().min(0).max(365).optional(),
    lockInMonths: z.number().int().min(0).max(120).optional(),
    roomType: z.string().trim().min(1).max(80).optional(),
    sharingCount: z.number().int().min(1).max(20).optional(),
    totalBeds: z.number().int().min(1).max(500).optional(),
    availableBeds: z.number().int().min(0).max(500).optional(),
    roomAvailable: z.boolean().optional(),
    bedAvailable: z.boolean().optional(),
    unitAvailable: z.boolean().optional(),
    bhk: z.number().int().min(0).max(20).optional(),
    roomCount: z.number().int().min(1).max(100).optional(),
    bathroomCount: z.number().int().min(0).max(50).optional(),
    floorsInHouse: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const ListingPoliciesDraftSchema = z
  .object({
    genderPolicy: z.enum(['male', 'female', 'any', 'family', 'other']).optional(),
    tenantPreference: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
    familyBachelorPreference: z.enum(['family', 'bachelors', 'family_or_bachelors']).optional(),
    meals: z.enum(['included', 'available_paid', 'not_available']).optional(),
    cooking: z.enum(['allowed', 'not_allowed', 'limited']).optional(),
    smoking: z.enum(['allowed', 'not_allowed']).optional(),
    pets: z.enum(['allowed', 'not_allowed', 'case_by_case']).optional(),
    curfew: z.string().trim().min(1).max(160).optional(),
    visitorPolicy: z.string().trim().min(1).max(300).optional(),
    bathroomAccess: z.enum(['attached', 'private', 'shared']).optional(),
    kitchenSetup: z.enum(['private', 'shared', 'none']).optional(),
    utilityChargingMethod: z.enum(['included', 'metered', 'fixed', 'actuals']).optional(),
    parking: z.enum(['none', 'two_wheeler', 'four_wheeler', 'two_and_four_wheeler']).optional(),
    houseRules: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
  })
  .strict();

export const ListingUnitDraftSchema = z
  .object({
    clientId: z.string().trim().min(1).max(80).optional(),
    roomType: z.string().trim().min(1).max(80).optional(),
    occupancy: z.number().int().min(1).max(20).optional(),
    totalBeds: z.number().int().min(1).max(500).optional(),
    availableBeds: z.number().int().min(0).max(500).optional(),
    rentOverrideRupees: RupeesSchema.optional(),
    availabilityDate: ListingAvailabilityDateSchema.optional(),
    genderPolicy: z.enum(['male', 'female', 'any', 'family', 'other']).optional(),
    status: z.enum(['draft', 'available', 'occupied', 'paused']).optional(),
    version: z.number().int().min(1).optional(),
  })
  .strict();

export const InventoryUnitStatusSchema = z.enum(['draft', 'available', 'occupied', 'paused']);
export type InventoryUnitStatus = z.infer<typeof InventoryUnitStatusSchema>;

export const OwnerInventoryUnitDtoSchema = z
  .object({
    id: z.string(),
    listingId: z.string(),
    status: InventoryUnitStatusSchema,
    roomType: z.string().optional(),
    occupancy: z.number().int().min(1).max(20).optional(),
    totalBeds: z.number().int().min(1).max(500).optional(),
    availableBeds: z.number().int().min(0).max(500).optional(),
    rentOverrideRupees: RupeesSchema.optional(),
    availabilityDate: ListingAvailabilityDateSchema.optional(),
    genderPolicy: z.enum(['male', 'female', 'any', 'family', 'other']).optional(),
    version: z.number().int().min(1),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type OwnerInventoryUnitDto = z.infer<typeof OwnerInventoryUnitDtoSchema>;

export const OwnerInventoryUnitCreateRequestSchema = ListingUnitDraftSchema.omit({
  clientId: true,
  version: true,
})
  .extend({
    expectedListingVersion: z.number().int().min(1),
    status: InventoryUnitStatusSchema.default('available'),
  })
  .strict();
export type OwnerInventoryUnitCreateRequest = z.infer<typeof OwnerInventoryUnitCreateRequestSchema>;

export const OwnerInventoryUnitPatchRequestSchema = ListingUnitDraftSchema.omit({
  clientId: true,
  version: true,
})
  .extend({
    expectedVersion: z.number().int().min(1),
    status: InventoryUnitStatusSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined ||
      value.roomType !== undefined ||
      value.occupancy !== undefined ||
      value.totalBeds !== undefined ||
      value.availableBeds !== undefined ||
      value.rentOverrideRupees !== undefined ||
      value.availabilityDate !== undefined ||
      value.genderPolicy !== undefined,
    { message: 'At least one inventory field is required' },
  );
export type OwnerInventoryUnitPatchRequest = z.infer<typeof OwnerInventoryUnitPatchRequestSchema>;

export const ListingDraftFieldsSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().min(1).max(3000).optional(),
    location: ListingLocationDraftSchema.optional(),
    cost: ListingCostDraftSchema.optional(),
    details: ListingDetailsDraftSchema.optional(),
    policies: ListingPoliciesDraftSchema.optional(),
    amenities: z.array(z.string().trim().min(1).max(80)).max(80).optional(),
    units: z.array(ListingUnitDraftSchema).max(100).optional(),
    zeroBrokerageClaimed: z.boolean().optional(),
  })
  .strict();

export const ListingDraftCreateRequestSchema = ListingDraftFieldsSchema.extend({
  category: ListingCategorySchema,
}).strict();
export type ListingDraftCreateRequest = z.infer<typeof ListingDraftCreateRequestSchema>;

export const ListingDraftUpdateRequestSchema = ListingDraftFieldsSchema.extend({
  version: z.number().int().min(1),
  category: ListingCategorySchema.optional(),
  targetStatus: ListingStateSchema.optional(),
}).strict();
export type ListingDraftUpdateRequest = z.infer<typeof ListingDraftUpdateRequestSchema>;

export const RequiredFieldKeySchema = z.enum([
  'category',
  'publisherRole',
  'title',
  'location.address',
  'location.address.city',
  'location.address.locality',
  'location.publicLocationLabel',
  'location.publicLocationMode',
  'cost.baseRentRupees',
  'cost.depositRupees',
  'cost.maintenanceRupees',
  'cost.mealChargeRupees',
  'cost.electricityMethod',
  'cost.waterRupees',
  'cost.wifiRupees',
  'details.availabilityDate',
  'details.minimumStayMonths',
  'details.noticePeriodDays',
  'details.furnishing',
  'amenities',
  'policies.tenantPreference',
  'policies.houseRules',
  'zeroBrokerageClaimed',
  'publisherDeclaration',
  'termsAcceptance',
  'photos.requiredGuidedSet',
  'details.roomType',
  'details.sharingCount',
  'details.totalBeds',
  'details.availableBeds',
  'policies.genderPolicy',
  'policies.meals',
  'policies.curfew',
  'policies.visitorPolicy',
  'policies.bathroomAccess',
  'amenities.wifi',
  'amenities.laundry',
  'amenities.powerBackup',
  'details.bedAvailable',
  'policies.cooking',
  'details.roomAvailable',
  'details.floor',
  'details.unitAvailable',
  'policies.kitchenSetup',
  'details.sizeSqFt',
  'policies.utilityChargingMethod',
  'details.bhk',
  'details.roomCount',
  'details.bathroomCount',
  'policies.familyBachelorPreference',
  'policies.parking',
  'details.floorsInHouse',
]);
export type RequiredFieldKey = z.infer<typeof RequiredFieldKeySchema>;

export const RequiredFieldRuleSchema = z
  .object({
    key: RequiredFieldKeySchema,
    labelKey: z.string().min(1),
    severity: z.enum(['required_for_submission']),
    phase: z.literal('phase_3a'),
  })
  .strict();
export type RequiredFieldRule = z.infer<typeof RequiredFieldRuleSchema>;

export const RequiredFieldMatrixSchema = z
  .object({
    category: ListingCategorySchema,
    version: z.literal('phase3a-v1'),
    status: z.literal('active'),
    fields: z.array(RequiredFieldRuleSchema),
  })
  .strict();
export type RequiredFieldMatrix = z.infer<typeof RequiredFieldMatrixSchema>;

const rule = (key: RequiredFieldKey): RequiredFieldRule => ({
  key,
  labelKey: `listing.required.${key}`,
  severity: 'required_for_submission',
  phase: 'phase_3a',
});

export const commonListingRequiredFieldKeys = [
  'category',
  'publisherRole',
  'title',
  'location.address',
  'location.address.city',
  'location.address.locality',
  'location.publicLocationLabel',
  'location.publicLocationMode',
  'cost.baseRentRupees',
  'cost.depositRupees',
  'cost.maintenanceRupees',
  'cost.mealChargeRupees',
  'cost.electricityMethod',
  'cost.waterRupees',
  'cost.wifiRupees',
  'details.availabilityDate',
  'details.minimumStayMonths',
  'details.noticePeriodDays',
  'details.furnishing',
  'amenities',
  'policies.tenantPreference',
  'policies.houseRules',
  'zeroBrokerageClaimed',
  'publisherDeclaration',
  'termsAcceptance',
  'photos.requiredGuidedSet',
] as const satisfies readonly RequiredFieldKey[];

export const categorySpecificRequiredFieldKeys: Record<
  ListingCategory,
  readonly RequiredFieldKey[]
> = {
  pg_hostel_bed: [
    'details.roomType',
    'details.sharingCount',
    'details.totalBeds',
    'details.availableBeds',
    'policies.genderPolicy',
    'policies.meals',
    'policies.curfew',
    'policies.visitorPolicy',
    'policies.bathroomAccess',
    'amenities.wifi',
    'amenities.laundry',
    'amenities.powerBackup',
  ],
  shared_room: [
    'details.sharingCount',
    'details.bedAvailable',
    'policies.genderPolicy',
    'policies.tenantPreference',
    'policies.bathroomAccess',
    'policies.cooking',
    'policies.visitorPolicy',
  ],
  independent_room: [
    'details.roomAvailable',
    'policies.bathroomAccess',
    'policies.cooking',
    'policies.visitorPolicy',
    'details.floor',
    'details.furnishing',
  ],
  studio_1rk: [
    'details.unitAvailable',
    'policies.kitchenSetup',
    'policies.bathroomAccess',
    'details.furnishing',
    'details.floor',
    'details.sizeSqFt',
    'policies.utilityChargingMethod',
  ],
  flat: [
    'details.bhk',
    'details.bathroomCount',
    'details.furnishing',
    'details.floor',
    'details.sizeSqFt',
    'policies.familyBachelorPreference',
    'policies.parking',
  ],
  independent_house: [
    'details.roomCount',
    'details.bathroomCount',
    'details.furnishing',
    'details.floorsInHouse',
    'details.sizeSqFt',
    'policies.parking',
    'policies.familyBachelorPreference',
  ],
};

export const listingRequiredFieldMatrices = Object.fromEntries(
  listingCategories.map((category) => [
    category,
    {
      category,
      version: 'phase3a-v1',
      status: 'active',
      fields: [
        ...commonListingRequiredFieldKeys,
        ...categorySpecificRequiredFieldKeys[category],
      ].map(rule),
    },
  ]),
) as Record<ListingCategory, RequiredFieldMatrix>;

export const MissingFieldSchema = z
  .object({
    key: RequiredFieldKeySchema,
    labelKey: z.string().min(1),
  })
  .strict();
export type MissingField = z.infer<typeof MissingFieldSchema>;

export const PublicCostDtoSchema = z
  .object({
    baseRentRupees: RupeesSchema.optional(),
    depositRupees: RupeesSchema.optional(),
    maintenanceRupees: RupeesSchema.optional(),
    mealChargeRupees: RupeesSchema.optional(),
    electricityMethod: ListingCostDraftSchema.shape.electricityMethod.optional(),
    electricityFixedRupees: RupeesSchema.optional(),
    waterRupees: RupeesSchema.optional(),
    wifiRupees: RupeesSchema.optional(),
    otherRecurringCharges: z.array(RecurringChargeDraftSchema).max(12).optional(),
    currency: z.literal('INR'),
  })
  .strict();
export type PublicCostDto = z.infer<typeof PublicCostDtoSchema>;

export const PublicLocationDtoSchema = z
  .object({
    city: z.string().optional(),
    locality: z.string().optional(),
    state: z.string().optional(),
    publicLocationLabel: z.string().optional(),
    approximateGeo: GeoPointSchema.pick({ latitude: true, longitude: true }).optional(),
  })
  .strict();
export type PublicLocationDto = z.infer<typeof PublicLocationDtoSchema>;

export const PublicListingDetailsDtoSchema = z
  .object({
    furnishing: ListingDetailsDraftSchema.shape.furnishing.optional(),
    availabilityDate: z.string().datetime().optional(),
    minimumStayMonths: z.number().int().min(0).max(120).optional(),
    noticePeriodDays: z.number().int().min(0).max(365).optional(),
    lockInMonths: z.number().int().min(0).max(120).optional(),
    roomType: z.string().optional(),
    sharingCount: z.number().int().min(1).max(20).optional(),
    totalBeds: z.number().int().min(1).max(500).optional(),
    availableBeds: z.number().int().min(0).max(500).optional(),
    roomAvailable: z.boolean().optional(),
    bedAvailable: z.boolean().optional(),
    unitAvailable: z.boolean().optional(),
    bhk: z.number().int().min(0).max(20).optional(),
    roomCount: z.number().int().min(1).max(100).optional(),
    bathroomCount: z.number().int().min(0).max(50).optional(),
    sizeSqFt: z.number().int().min(20).max(100_000).optional(),
    floor: z.number().int().min(-2).max(200).optional(),
    totalFloors: z.number().int().min(0).max(200).optional(),
    floorsInHouse: z.number().int().min(1).max(50).optional(),
  })
  .strict();
export type PublicListingDetailsDto = z.infer<typeof PublicListingDetailsDtoSchema>;

export const PublicListingPoliciesDtoSchema = ListingPoliciesDraftSchema.pick({
  genderPolicy: true,
  tenantPreference: true,
  familyBachelorPreference: true,
  meals: true,
  cooking: true,
  smoking: true,
  pets: true,
  curfew: true,
  visitorPolicy: true,
  bathroomAccess: true,
  kitchenSetup: true,
  utilityChargingMethod: true,
  parking: true,
  houseRules: true,
}).strict();
export type PublicListingPoliciesDto = z.infer<typeof PublicListingPoliciesDtoSchema>;

export const PublisherTypeSchema = z.enum(['owner', 'pg_manager']);
export type PublisherType = z.infer<typeof PublisherTypeSchema>;

export const PublicListingDtoSchema = z
  .object({
    id: z.string(),
    category: ListingCategorySchema,
    status: z.literal('live'),
    title: z.string().optional(),
    description: z.string().optional(),
    location: PublicLocationDtoSchema,
    cost: PublicCostDtoSchema,
    amenities: z.array(z.string()).max(80),
    details: PublicListingDetailsDtoSchema,
    policies: PublicListingPoliciesDtoSchema,
    publisherType: PublisherTypeSchema,
    zeroBrokerage: z.boolean(),
    zeroBrokerageLabel: z.string(),
    availabilityLastConfirmedAt: z.string().datetime().optional(),
    freshnessStatus: z.enum(['fresh', 'confirmation_due', 'stale_suppressed']).optional(),
    media: z
      .array(z.lazy(() => PublicMediaDtoSchema))
      .max(40)
      .optional(),
    coverPhoto: z.lazy(() => PublicMediaDtoSchema).optional(),
    safetyWarning: z.string().min(1).max(500).optional(),
    liveAt: z.string().datetime().optional(),
    version: z.number().int().min(1),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type PublicListingDto = z.infer<typeof PublicListingDtoSchema>;

export const ListingEditClassSchema = z.enum(['harmless', 'material', 'prohibited']);
export type ListingEditClass = z.infer<typeof ListingEditClassSchema>;

export const ListingEditChangedFieldSchema = z
  .object({
    path: z.string().min(1).max(120),
    classification: ListingEditClassSchema,
    beforeSummary: z.string().max(160).optional(),
    afterSummary: z.string().max(160).optional(),
  })
  .strict();
export type ListingEditChangedField = z.infer<typeof ListingEditChangedFieldSchema>;

export const ListingPendingRevisionStatusSchema = z.enum([
  'automated_check',
  'manual_review',
  'changes_required',
  'rejected',
]);
export type ListingPendingRevisionStatus = z.infer<typeof ListingPendingRevisionStatusSchema>;

export const OwnerPendingListingRevisionDtoSchema = z
  .object({
    id: z.string(),
    status: ListingPendingRevisionStatusSchema,
    baseVersion: z.number().int().min(1),
    revisionVersion: z.number().int().min(1),
    changedFields: z.array(ListingEditChangedFieldSchema).max(80),
    manualReviewRequired: z.boolean(),
    reasonCodes: z.array(AutomatedListingCheckReasonCodeSchema),
    messages: z.array(z.string().min(1).max(300)),
    submittedAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type OwnerPendingListingRevisionDto = z.infer<typeof OwnerPendingListingRevisionDtoSchema>;

export const OwnerListingDtoSchema = z
  .object({
    id: z.string(),
    ownerId: z.string(),
    category: ListingCategorySchema,
    publisherRole: PublisherRoleSchema,
    status: ListingStateSchema,
    draft: ListingDraftFieldsSchema,
    missingRequiredFields: z.array(MissingFieldSchema),
    version: z.number().int().min(1),
    pendingRevision: OwnerPendingListingRevisionDtoSchema.optional(),
    freshness: z
      .object({
        lastConfirmedAt: z.string().datetime().optional(),
        nextConfirmationDueAt: z.string().datetime().optional(),
        staleSuppressedAt: z.string().datetime().optional(),
      })
      .strict()
      .optional(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type OwnerListingDto = z.infer<typeof OwnerListingDtoSchema>;

export const OwnerListingOperationSchema = z.enum(['pause', 'renew', 'mark_rented', 'republish']);
export type OwnerListingOperation = z.infer<typeof OwnerListingOperationSchema>;

export const OwnerListingOperationRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    reason: z.string().trim().max(300).optional(),
    availabilityDate: ListingAvailabilityDateSchema.optional(),
  })
  .strict();
export type OwnerListingOperationRequest = z.infer<typeof OwnerListingOperationRequestSchema>;

export const OwnerListingOperationResponseSchema = z
  .object({ listing: OwnerListingDtoSchema })
  .strict();
export type OwnerListingOperationResponse = z.infer<typeof OwnerListingOperationResponseSchema>;

export const OwnerDashboardResponseSchema = z
  .object({
    totals: z
      .object({
        live: z.number().int().min(0),
        paused: z.number().int().min(0),
        occupied: z.number().int().min(0),
        expired: z.number().int().min(0),
        needsAttention: z.number().int().min(0),
      })
      .strict(),
    metrics: z
      .object({
        activeListings: z.number().int().min(0),
        totalViews: z.number().int().min(0),
        totalFavorites: z.number().int().min(0),
        contactRequests: z.number().int().min(0),
        visitRequests: z.number().int().min(0),
        responseRatePct: z.number().int().min(0).max(100).optional(),
        typicalResponseMinutes: z.number().int().min(0).optional(),
      })
      .strict(),
    listings: z.array(OwnerListingDtoSchema),
    leads: z
      .array(z.lazy(() => OwnerLeadSummaryDtoSchema))
      .max(50)
      .optional(),
  })
  .strict();
export type OwnerDashboardResponse = z.infer<typeof OwnerDashboardResponseSchema>;

export const contactRequestStatuses = ['pending', 'accepted', 'declined', 'cancelled'] as const;
export const ContactRequestStatusSchema = z.enum(contactRequestStatuses);
export type ContactRequestStatus = z.infer<typeof ContactRequestStatusSchema>;

export const ContactRequestCreateRequestSchema = z
  .object({
    propertyId: z.string().min(1),
    message: z.string().trim().min(1).max(500).optional(),
    requestPhoneReveal: z.boolean().default(false),
  })
  .strict();
export type ContactRequestCreateRequest = z.infer<typeof ContactRequestCreateRequestSchema>;

export const ContactRequestAcceptRequestSchema = z
  .object({
    sharePhone: z.boolean().default(false),
    shareExactAddress: z.boolean().default(false),
    responseMessage: z.string().trim().min(1).max(500).optional(),
  })
  .strict();
export type ContactRequestAcceptRequest = z.infer<typeof ContactRequestAcceptRequestSchema>;

export const ContactRequestDeclineRequestSchema = z
  .object({
    reason: z.string().trim().min(1).max(300),
  })
  .strict();
export type ContactRequestDeclineRequest = z.infer<typeof ContactRequestDeclineRequestSchema>;

export const ContactRequestDtoSchema = z
  .object({
    id: z.string(),
    propertyId: z.string(),
    seekerId: z.string(),
    ownerId: z.string(),
    status: ContactRequestStatusSchema,
    message: z.string().max(500).optional(),
    requestPhoneReveal: z.boolean(),
    phoneRevealApproved: z.boolean(),
    exactAddressShared: z.boolean(),
    safetyWarning: z.string().min(1).max(500),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    decidedAt: z.string().datetime().optional(),
  })
  .strict();
export type ContactRequestDto = z.infer<typeof ContactRequestDtoSchema>;

export const conversationStates = ['active', 'ended', 'blocked'] as const;
export const ConversationStateSchema = z.enum(conversationStates);
export type ConversationState = z.infer<typeof ConversationStateSchema>;

export const quickQuestionKeys = [
  'publisher_role_confirm',
  'brokerage_confirm',
  'availability_confirm',
  'complete_monthly_cost',
  'visit_request',
  'exact_location_request',
] as const;
export const QuickQuestionKeySchema = z.enum(quickQuestionKeys);
export type QuickQuestionKey = z.infer<typeof QuickQuestionKeySchema>;

export const messageTypes = ['text', 'quick_question', 'system'] as const;
export const MessageTypeSchema = z.enum(messageTypes);
export type MessageType = z.infer<typeof MessageTypeSchema>;

export const ConversationCreateRequestSchema = z
  .object({
    propertyId: z.string().min(1),
    initialMessage: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();
export type ConversationCreateRequest = z.infer<typeof ConversationCreateRequestSchema>;

export const MessageCreateRequestSchema = z
  .object({
    type: MessageTypeSchema,
    text: z.string().trim().min(1).max(1000).optional(),
    quickQuestionKey: QuickQuestionKeySchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.type === 'text' && !value.text) {
      context.addIssue({ code: 'custom', path: ['text'], message: 'Text is required' });
    }
    if (value.type === 'quick_question' && !value.quickQuestionKey) {
      context.addIssue({
        code: 'custom',
        path: ['quickQuestionKey'],
        message: 'Quick question is required',
      });
    }
    if (value.type === 'system') {
      context.addIssue({
        code: 'custom',
        path: ['type'],
        message: 'System messages are server-created',
      });
    }
  });
export type MessageCreateRequest = z.infer<typeof MessageCreateRequestSchema>;

export const MessageReadRequestSchema = z.object({ lastReadMessageId: z.string().min(1) }).strict();
export type MessageReadRequest = z.infer<typeof MessageReadRequestSchema>;

export const ConversationEndRequestSchema = z
  .object({ reason: z.string().trim().min(1).max(300) })
  .strict();
export type ConversationEndRequest = z.infer<typeof ConversationEndRequestSchema>;

export const MessageDtoSchema = z
  .object({
    id: z.string(),
    conversationId: z.string(),
    senderId: z.string(),
    type: MessageTypeSchema,
    text: z.string().max(1000).optional(),
    quickQuestionKey: QuickQuestionKeySchema.optional(),
    advancePaymentDemand: z.boolean(),
    deliveredAt: z.string().datetime().optional(),
    readBy: z.array(z.object({ userId: z.string(), readAt: z.string().datetime() }).strict()),
    createdAt: z.string().datetime(),
  })
  .strict();
export type MessageDto = z.infer<typeof MessageDtoSchema>;

export const ConversationDtoSchema = z
  .object({
    id: z.string(),
    propertyId: z.string(),
    seekerId: z.string(),
    ownerId: z.string(),
    state: ConversationStateSchema,
    contactRequestId: z.string().optional(),
    lastMessageAt: z.string().datetime().optional(),
    lastReadMessageId: z.string().optional(),
    unreadCount: z.number().int().min(0),
    safetyWarning: z.string().min(1).max(500),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type ConversationDto = z.infer<typeof ConversationDtoSchema>;

export const ConversationListQuerySchema = z
  .object({
    cursor: z.string().trim().min(1).max(600).optional(),
    state: ConversationStateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type ConversationListQuery = z.infer<typeof ConversationListQuerySchema>;

export const MessageListQuerySchema = z
  .object({
    cursor: z.string().trim().min(1).max(600).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(30),
  })
  .strict();
export type MessageListQuery = z.infer<typeof MessageListQuerySchema>;

export const ConversationListResponseSchema = z
  .object({ results: z.array(ConversationDtoSchema), nextCursor: z.string().optional() })
  .strict();
export type ConversationListResponse = z.infer<typeof ConversationListResponseSchema>;

export const MessageListResponseSchema = z
  .object({ messages: z.array(MessageDtoSchema), nextCursor: z.string().optional() })
  .strict();
export type MessageListResponse = z.infer<typeof MessageListResponseSchema>;

export const BlockCreateRequestSchema = z
  .object({
    blockedUserId: z.string().min(1),
    reason: z.string().trim().max(300).optional(),
  })
  .strict();
export type BlockCreateRequest = z.infer<typeof BlockCreateRequestSchema>;

export const BlockDtoSchema = z
  .object({
    id: z.string(),
    blockerId: z.string(),
    blockedUserId: z.string(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type BlockDto = z.infer<typeof BlockDtoSchema>;

export const visitRequestStatuses = [
  'requested',
  'accepted',
  'proposed',
  'cancelled',
  'declined',
  'completed',
] as const;
export const VisitRequestStatusSchema = z.enum(visitRequestStatuses);
export type VisitRequestStatus = z.infer<typeof VisitRequestStatusSchema>;

export const VisitWindowSchema = z
  .object({
    startsAt: z.string().datetime(),
    endsAt: z.string().datetime(),
  })
  .strict()
  .refine((value) => Date.parse(value.endsAt) > Date.parse(value.startsAt), {
    message: 'Visit window must end after it starts',
    path: ['endsAt'],
  });
export type VisitWindow = z.infer<typeof VisitWindowSchema>;

export const VisitRequestCreateRequestSchema = z
  .object({
    propertyId: z.string().min(1),
    dateWindows: z.array(VisitWindowSchema).min(1).max(3),
    visitorCount: z.number().int().min(1).max(8),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type VisitRequestCreateRequest = z.infer<typeof VisitRequestCreateRequestSchema>;

export const VisitAcceptRequestSchema = z.object({ finalTime: VisitWindowSchema }).strict();
export type VisitAcceptRequest = z.infer<typeof VisitAcceptRequestSchema>;

export const VisitProposeRequestSchema = z
  .object({
    proposedWindows: z.array(VisitWindowSchema).min(1).max(3),
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type VisitProposeRequest = z.infer<typeof VisitProposeRequestSchema>;

export const VisitCancelRequestSchema = z
  .object({ reason: z.string().trim().min(1).max(300) })
  .strict();
export type VisitCancelRequest = z.infer<typeof VisitCancelRequestSchema>;

export const VisitCompleteRequestSchema = z.object({ completedAt: z.string().datetime() }).strict();
export type VisitCompleteRequest = z.infer<typeof VisitCompleteRequestSchema>;

export const VisitOutcomeSchema = z.enum([
  'unsuitable',
  'considering',
  'applied',
  'moved_in',
  'safety_issue',
]);
export type VisitOutcome = z.infer<typeof VisitOutcomeSchema>;

export const VisitOutcomeRequestSchema = z
  .object({
    outcome: VisitOutcomeSchema,
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type VisitOutcomeRequest = z.infer<typeof VisitOutcomeRequestSchema>;

export const VisitDtoSchema = z
  .object({
    id: z.string(),
    propertyId: z.string(),
    seekerId: z.string(),
    ownerId: z.string(),
    status: VisitRequestStatusSchema,
    requestedWindows: z.array(VisitWindowSchema),
    proposedWindows: z.array(VisitWindowSchema).optional(),
    finalTime: VisitWindowSchema.optional(),
    visitorCount: z.number().int().min(1).max(8),
    note: z.string().max(500).optional(),
    cancellationReason: z.string().max(300).optional(),
    outcome: VisitOutcomeSchema.optional(),
    safetyWarning: z.string().min(1).max(500),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    decidedAt: z.string().datetime().optional(),
    completedAt: z.string().datetime().optional(),
  })
  .strict();
export type VisitDto = z.infer<typeof VisitDtoSchema>;

export const notificationTypes = [
  'contact_request_created',
  'contact_request_accepted',
  'contact_request_declined',
  'message_received',
  'visit_requested',
  'visit_accepted',
  'visit_proposed',
  'visit_cancelled',
  'visit_completed',
] as const;
export const NotificationTypeSchema = z.enum(notificationTypes);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NotificationDtoSchema = z
  .object({
    id: z.string(),
    userId: z.string(),
    eventType: NotificationTypeSchema,
    status: z.enum(['queued', 'delivered', 'failed']),
    relatedId: z.string().optional(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type NotificationDto = z.infer<typeof NotificationDtoSchema>;

export const OwnerLeadSummaryDtoSchema = z
  .object({
    propertyId: z.string(),
    title: z.string().optional(),
    contactRequests: z.number().int().min(0),
    pendingContactRequests: z.number().int().min(0),
    visitRequests: z.number().int().min(0),
    upcomingVisits: z.number().int().min(0),
    unreadMessages: z.number().int().min(0),
    lastActivityAt: z.string().datetime().optional(),
  })
  .strict();
export type OwnerLeadSummaryDto = z.infer<typeof OwnerLeadSummaryDtoSchema>;

export const OwnerInventoryListResponseSchema = z
  .object({ results: z.array(OwnerInventoryUnitDtoSchema) })
  .strict();
export type OwnerInventoryListResponse = z.infer<typeof OwnerInventoryListResponseSchema>;

export const AdminListingDtoSchema = OwnerListingDtoSchema.extend({
  automatedCheckSummary: z
    .object({
      status: z.literal('not_run'),
    })
    .strict()
    .optional(),
});
export type AdminListingDto = z.infer<typeof AdminListingDtoSchema>;

export const guidedPhotoLabels = [
  'exterior',
  'room',
  'bathroom',
  'kitchen',
  'common_area',
  'cover',
  'other',
] as const;
export const GuidedPhotoLabelSchema = z.enum(guidedPhotoLabels);
export type GuidedPhotoLabel = z.infer<typeof GuidedPhotoLabelSchema>;

export const approvedListingPhotoMimeTypes = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
] as const;
export const ListingPhotoMimeTypeSchema = z.enum(approvedListingPhotoMimeTypes);
export type ListingPhotoMimeType = z.infer<typeof ListingPhotoMimeTypeSchema>;

export const approvedListingPhotoFormats = ['jpg', 'jpeg', 'png', 'webp', 'avif'] as const;
export const ListingPhotoFormatSchema = z.enum(approvedListingPhotoFormats);
export type ListingPhotoFormat = z.infer<typeof ListingPhotoFormatSchema>;

export const MediaProviderSchema = z.enum(['cloudinary', 'memory']);
export type MediaProviderName = z.infer<typeof MediaProviderSchema>;

export const MediaAssetStatusSchema = z.enum(['ready', 'delete_pending', 'deleted', 'rejected']);
export type MediaAssetStatus = z.infer<typeof MediaAssetStatusSchema>;

const boundedMediaFilename = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (value) =>
      ![...value].some((character) => {
        const code = character.charCodeAt(0);
        return code < 32 || '<>:"|?*'.includes(character);
      }),
    'File name contains unsupported characters',
  );

const positiveDimension = z.number().int().positive().max(20_000);
const mediaByteSize = z.number().int().positive().max(20_000_000);

export const SignedListingPhotoUploadRequestSchema = z
  .object({
    fileName: boundedMediaFilename,
    mimeType: ListingPhotoMimeTypeSchema,
    sizeBytes: mediaByteSize,
    guidedLabel: GuidedPhotoLabelSchema.optional(),
  })
  .strict();
export type SignedListingPhotoUploadRequest = z.infer<typeof SignedListingPhotoUploadRequestSchema>;

export const SignedListingPhotoUploadResponseSchema = z
  .object({
    uploadUrl: z.string().url(),
    provider: MediaProviderSchema,
    publicId: z.string().min(1).max(240),
    resourceType: z.literal('image'),
    expiresAt: z.string().datetime(),
    maxBytes: mediaByteSize,
    allowedMimeTypes: z.array(ListingPhotoMimeTypeSchema),
    params: z
      .object({
        apiKey: z.string().min(1),
        timestamp: z.number().int().positive(),
        signature: z.string().min(20).max(256),
        publicId: z.string().min(1).max(240),
        overwrite: z.literal(false),
        uniqueFilename: z.literal(false),
        useFilename: z.literal(false),
      })
      .strict(),
  })
  .strict();
export type SignedListingPhotoUploadResponse = z.infer<
  typeof SignedListingPhotoUploadResponseSchema
>;

export const CompleteListingPhotoUploadRequestSchema = z
  .object({
    publicId: z.string().min(1).max(240),
    version: z.number().int().positive(),
    signature: z.string().min(20).max(256),
    signedUploadTimestamp: z.number().int().positive(),
    signedUploadSignature: z.string().min(20).max(256),
    resourceType: z.literal('image'),
    format: ListingPhotoFormatSchema,
    mimeType: ListingPhotoMimeTypeSchema,
    bytes: mediaByteSize,
    width: positiveDimension,
    height: positiveDimension,
    originalFilename: boundedMediaFilename.optional(),
    guidedLabel: GuidedPhotoLabelSchema.optional(),
  })
  .strict();
export type CompleteListingPhotoUploadRequest = z.infer<
  typeof CompleteListingPhotoUploadRequestSchema
>;

export const OwnerMediaDtoSchema = z
  .object({
    id: z.string(),
    listingId: z.string(),
    guidedLabel: GuidedPhotoLabelSchema.optional(),
    sortOrder: z.number().int().min(0),
    status: MediaAssetStatusSchema,
    mimeType: ListingPhotoMimeTypeSchema,
    format: ListingPhotoFormatSchema,
    bytes: mediaByteSize,
    width: positiveDimension,
    height: positiveDimension,
    urls: z
      .object({
        thumbnail: z.string().url(),
        display: z.string().url(),
      })
      .strict(),
    version: z.number().int().min(1),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type OwnerMediaDto = z.infer<typeof OwnerMediaDtoSchema>;

export const PublicMediaDtoSchema = z
  .object({
    id: z.string(),
    guidedLabel: GuidedPhotoLabelSchema.optional(),
    sortOrder: z.number().int().min(0),
    urls: z
      .object({
        thumbnail: z.string().url(),
        display: z.string().url(),
      })
      .strict(),
    width: positiveDimension,
    height: positiveDimension,
  })
  .strict();
export type PublicMediaDto = z.infer<typeof PublicMediaDtoSchema>;

export const PublicListingSortSchema = z.enum(['newest', 'oldest', 'relevance']);
export type PublicListingSort = z.infer<typeof PublicListingSortSchema>;

const boundedSearchText = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[\p{L}\p{N}\s.,'&()/+-]+$/u, 'Search text contains unsupported characters');

const normalizedStringList = z.preprocess(
  (value) => {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string')
      return value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    return value;
  },
  z.array(z.string().trim().min(1).max(80)).max(24),
);

const BooleanQuerySchema = z.preprocess((value) => {
  if (value === true || value === false) return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean());

const publicListingFilterShape = {
  city: z.string().trim().min(1).max(80).optional(),
  locality: z.string().trim().min(1).max(80).optional(),
  state: z.string().trim().min(1).max(80).optional(),
  category: ListingCategorySchema.optional(),
  minRent: z.coerce.number().int().min(0).max(100_000_000).optional(),
  maxRent: z.coerce.number().int().min(0).max(100_000_000).optional(),
  amenities: normalizedStringList.optional(),
  furnishing: ListingDetailsDraftSchema.shape.furnishing.optional(),
  tenantPreference: normalizedStringList.optional(),
  availableOnOrBefore: z.string().datetime().optional(),
  bhk: z.coerce.number().int().min(0).max(20).optional(),
  minAvailableBeds: z.coerce.number().int().min(1).max(500).optional(),
  roomAvailable: BooleanQuerySchema.optional(),
  bedAvailable: BooleanQuerySchema.optional(),
  unitAvailable: BooleanQuerySchema.optional(),
  publisherType: PublisherTypeSchema.optional(),
  zeroBrokerageOnly: BooleanQuerySchema.optional(),
  q: boundedSearchText.optional(),
} as const;

const refineRentRange = (
  value: { minRent?: number | undefined; maxRent?: number | undefined },
  context: z.RefinementCtx,
) => {
  if (value.minRent !== undefined && value.maxRent !== undefined && value.minRent > value.maxRent) {
    context.addIssue({
      code: 'custom',
      path: ['minRent'],
      message: 'minRent cannot exceed maxRent',
    });
  }
};

export const PublicListingFiltersSchema = z
  .object(publicListingFilterShape)
  .strict()
  .superRefine(refineRentRange);
export type PublicListingFilters = z.infer<typeof PublicListingFiltersSchema>;

export const PublicListingQuerySchema = z
  .object(publicListingFilterShape)
  .strict()
  .extend({
    sort: PublicListingSortSchema.default('newest'),
    cursor: z.string().trim().min(1).max(600).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .superRefine(refineRentRange);
export type PublicListingQuery = z.infer<typeof PublicListingQuerySchema>;

const { q: publicMapQueryText, ...publicMapFilterShape } = publicListingFilterShape;
void publicMapQueryText;

export const PublicMapQuerySchema = z
  .object(publicMapFilterShape)
  .strict()
  .extend({
    north: z.coerce.number().min(-90).max(90).optional(),
    south: z.coerce.number().min(-90).max(90).optional(),
    east: z.coerce.number().min(-180).max(180).optional(),
    west: z.coerce.number().min(-180).max(180).optional(),
    latitude: z.coerce.number().min(-90).max(90).optional(),
    longitude: z.coerce.number().min(-180).max(180).optional(),
    radiusKm: z.coerce.number().positive().max(25).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(100),
  })
  .superRefine((value, context) => {
    refineRentRange(value, context);
    const bboxFields = [value.north, value.south, value.east, value.west];
    const hasAnyBox = bboxFields.some((item) => item !== undefined);
    const hasAllBox = bboxFields.every((item) => item !== undefined);
    if (hasAnyBox && !hasAllBox) {
      context.addIssue({
        code: 'custom',
        path: ['north'],
        message: 'Bounding boxes require north, south, east and west',
      });
    }
    if (hasAllBox && value.north! <= value.south!) {
      context.addIssue({
        code: 'custom',
        path: ['north'],
        message: 'north must be greater than south',
      });
    }
    const hasNearby =
      value.latitude !== undefined || value.longitude !== undefined || value.radiusKm !== undefined;
    if (
      hasNearby &&
      (value.latitude === undefined ||
        value.longitude === undefined ||
        value.radiusKm === undefined)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['latitude'],
        message: 'Nearby search requires latitude, longitude and radiusKm',
      });
    }
  });
export type PublicMapQuery = z.infer<typeof PublicMapQuerySchema>;

export const PublicListingListResponseSchema = z
  .object({
    results: z.array(PublicListingDtoSchema),
    nextCursor: z.string().optional(),
    appliedFilters: PublicListingFiltersSchema,
  })
  .strict();
export type PublicListingListResponse = z.infer<typeof PublicListingListResponseSchema>;

export const PublicListingDetailResponseSchema = z
  .object({ listing: PublicListingDtoSchema.extend({ media: z.array(PublicMediaDtoSchema) }) })
  .strict();
export type PublicListingDetailResponse = z.infer<typeof PublicListingDetailResponseSchema>;

export const PublicListingMediaResponseSchema = z
  .object({ results: z.array(PublicMediaDtoSchema), coverPhoto: PublicMediaDtoSchema.optional() })
  .strict();
export type PublicListingMediaResponse = z.infer<typeof PublicListingMediaResponseSchema>;

export const PublicMapPointDtoSchema = z
  .object({
    listingId: z.string(),
    category: ListingCategorySchema,
    title: z.string().optional(),
    location: PublicLocationDtoSchema.required({ approximateGeo: true }),
    rentRupees: RupeesSchema.optional(),
    publisherType: PublisherTypeSchema,
    zeroBrokerage: z.boolean(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type PublicMapPointDto = z.infer<typeof PublicMapPointDtoSchema>;

export const PublicMapResponseSchema = z
  .object({ results: z.array(PublicMapPointDtoSchema), appliedFilters: PublicListingFiltersSchema })
  .strict();
export type PublicMapResponse = z.infer<typeof PublicMapResponseSchema>;

export const FavoriteListingDtoSchema = z
  .object({
    id: z.string(),
    listingId: z.string(),
    listing: PublicListingDtoSchema.nullable(),
    hidden: z.boolean(),
    hiddenReason: z.literal('not_live').optional(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type FavoriteListingDto = z.infer<typeof FavoriteListingDtoSchema>;

export const FavoritesListResponseSchema = z
  .object({ results: z.array(FavoriteListingDtoSchema), nextCursor: z.string().optional() })
  .strict();
export type FavoritesListResponse = z.infer<typeof FavoritesListResponseSchema>;

export const SavedSearchCreateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    filters: PublicListingFiltersSchema,
  })
  .strict();
export type SavedSearchCreateRequest = z.infer<typeof SavedSearchCreateRequestSchema>;

export const SavedSearchPatchRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    name: z.string().trim().min(1).max(80).optional(),
    filters: PublicListingFiltersSchema.optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.filters !== undefined, {
    message: 'At least one saved-search field is required',
  });
export type SavedSearchPatchRequest = z.infer<typeof SavedSearchPatchRequestSchema>;

export const SavedSearchDtoSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    filters: PublicListingFiltersSchema,
    version: z.number().int().min(1),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type SavedSearchDto = z.infer<typeof SavedSearchDtoSchema>;

export const SavedSearchListResponseSchema = z
  .object({ results: z.array(SavedSearchDtoSchema), limit: z.number().int().min(1) })
  .strict();
export type SavedSearchListResponse = z.infer<typeof SavedSearchListResponseSchema>;

export const AdminMediaDtoSchema = OwnerMediaDtoSchema.extend({
  provider: MediaProviderSchema,
  providerAssetId: z.string().min(1),
  publicId: z.string().min(1),
});
export type AdminMediaDto = z.infer<typeof AdminMediaDtoSchema>;

export const ListingEditSubmitRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    expectedMediaOrderVersion: z.number().int().min(1).optional(),
    category: ListingCategorySchema.optional(),
    patch: ListingDraftFieldsSchema,
  })
  .strict();
export type ListingEditSubmitRequest = z.infer<typeof ListingEditSubmitRequestSchema>;

export const ListingEditSubmitResultSchema = z
  .object({
    listingId: z.string(),
    classification: ListingEditClassSchema,
    status: ListingStateSchema,
    version: z.number().int().min(1),
    manualReviewRequired: z.boolean(),
    changedFields: z.array(ListingEditChangedFieldSchema).max(80),
    pendingRevision: OwnerPendingListingRevisionDtoSchema.optional(),
    reasonCodes: z.array(AutomatedListingCheckReasonCodeSchema),
    messages: z.array(z.string().min(1).max(300)),
    checkRunId: z.string().optional(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type ListingEditSubmitResult = z.infer<typeof ListingEditSubmitResultSchema>;

export const ListingEditableStateResponseSchema = z
  .object({
    listing: OwnerListingDtoSchema,
    mediaOrderVersion: z.number().int().min(1),
  })
  .strict();
export type ListingEditableStateResponse = z.infer<typeof ListingEditableStateResponseSchema>;

export const CancelPendingListingRevisionRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
  })
  .strict();
export type CancelPendingListingRevisionRequest = z.infer<
  typeof CancelPendingListingRevisionRequestSchema
>;

export const AdminListingReviewStatusSchema = z.enum(['pending']);
export type AdminListingReviewStatus = z.infer<typeof AdminListingReviewStatusSchema>;

export const AdminListingReviewOrderSchema = z.enum(['oldest', 'newest']);
export type AdminListingReviewOrder = z.infer<typeof AdminListingReviewOrderSchema>;

export const AdminListingReviewDecisionSchema = z.enum(['approve', 'request_changes', 'reject']);
export type AdminListingReviewDecision = z.infer<typeof AdminListingReviewDecisionSchema>;

export const AdminListingReviewReasonCodeSchema = z.enum([
  'meets_policy',
  'missing_or_unclear_information',
  'photo_quality_issue',
  'contact_info_in_text',
  'brokerage_language_detected',
  'prohibited_text_detected',
  'duplicate_listing_signal',
  'inconsistent_category_details',
  'unsafe_or_fraud_risk',
  'other_policy_issue',
]);
export type AdminListingReviewReasonCode = z.infer<typeof AdminListingReviewReasonCodeSchema>;

export const AdminListingReviewFiltersSchema = z
  .object({
    status: AdminListingReviewStatusSchema.default('pending'),
    category: ListingCategorySchema.optional(),
    reasonCode: AutomatedListingCheckReasonCodeSchema.optional(),
    order: AdminListingReviewOrderSchema.default('oldest'),
    cursor: z.string().trim().min(1).max(600).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export type AdminListingReviewFilters = z.infer<typeof AdminListingReviewFiltersSchema>;

export const AdminReviewRiskSummarySchema = z
  .object({
    checkRunId: z.string(),
    result: AutomatedListingCheckDecisionSchema,
    reasonCodes: z.array(AutomatedListingCheckReasonCodeSchema),
    messages: z.array(z.string().min(1).max(300)),
    createdAt: z.string().datetime(),
  })
  .strict();
export type AdminReviewRiskSummary = z.infer<typeof AdminReviewRiskSummarySchema>;

export const AdminPublisherDeclarationSummarySchema = z
  .object({
    publisherRole: PublisherRoleSchema,
    phoneVerified: z.boolean(),
    declarationTextVersion: z.string(),
    termsVersion: z.string(),
    declaredAge18: z.boolean(),
    declaredNoBrokerage: z.boolean(),
    acceptedAt: z.string().datetime(),
  })
  .strict();
export type AdminPublisherDeclarationSummary = z.infer<
  typeof AdminPublisherDeclarationSummarySchema
>;

export const AdminGuidedPhotoSummarySchema = z
  .object({
    id: z.string(),
    guidedLabel: GuidedPhotoLabelSchema.optional(),
    sortOrder: z.number().int().min(0),
    status: MediaAssetStatusSchema,
    mimeType: ListingPhotoMimeTypeSchema,
    bytes: mediaByteSize,
    width: positiveDimension,
    height: positiveDimension,
    urls: z
      .object({
        thumbnail: z.string().url(),
        display: z.string().url(),
      })
      .strict(),
    createdAt: z.string().datetime(),
  })
  .strict();
export type AdminGuidedPhotoSummary = z.infer<typeof AdminGuidedPhotoSummarySchema>;

export const AdminReviewDecisionRecordSchema = z
  .object({
    id: z.string(),
    decision: AdminListingReviewDecisionSchema,
    fromStatus: ListingStateSchema,
    toStatus: ListingStateSchema,
    reasonCode: AdminListingReviewReasonCodeSchema,
    note: z.string().max(1000).optional(),
    createdAt: z.string().datetime(),
    correlationId: CorrelationIdSchema.optional(),
  })
  .strict();
export type AdminReviewDecisionRecord = z.infer<typeof AdminReviewDecisionRecordSchema>;

export const AdminListingReviewQueueItemSchema = z
  .object({
    listingId: z.string(),
    category: ListingCategorySchema,
    title: z.string().optional(),
    status: z.literal('manual_review'),
    version: z.number().int().min(1),
    submittedAt: z.string().datetime().optional(),
    updatedAt: z.string().datetime(),
    location: z
      .object({
        city: z.string().optional(),
        locality: z.string().optional(),
        publicLocationLabel: z.string().optional(),
      })
      .strict(),
    publisher: AdminPublisherDeclarationSummarySchema.pick({
      publisherRole: true,
      phoneVerified: true,
    }),
    risk: AdminReviewRiskSummarySchema.optional(),
    media: z
      .object({
        totalReady: z.number().int().min(0),
        guidedLabels: z.array(GuidedPhotoLabelSchema),
        coverUrl: z.string().url().optional(),
      })
      .strict(),
  })
  .strict();
export type AdminListingReviewQueueItem = z.infer<typeof AdminListingReviewQueueItemSchema>;

export const AdminReviewListingDtoSchema = OwnerListingDtoSchema.omit({
  ownerId: true,
}).extend({
  submittedAt: z.string().datetime().optional(),
});
export type AdminReviewListingDto = z.infer<typeof AdminReviewListingDtoSchema>;

export const AdminReviewDecisionListingDtoSchema = z
  .object({
    id: z.string(),
    category: ListingCategorySchema,
    publisherRole: PublisherRoleSchema,
    status: ListingStateSchema,
    version: z.number().int().min(1),
    submittedAt: z.string().datetime().optional(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type AdminReviewDecisionListingDto = z.infer<typeof AdminReviewDecisionListingDtoSchema>;

export const AdminListingReviewDetailSchema = z
  .object({
    reviewKind: z.enum(['initial_submission', 'material_edit']),
    listing: AdminReviewListingDtoSchema.extend({
      status: z.literal('manual_review'),
    }),
    changedFields: z.array(ListingEditChangedFieldSchema).max(80).optional(),
    baseVersion: z.number().int().min(1).optional(),
    revisionId: z.string().optional(),
    publisher: AdminPublisherDeclarationSummarySchema,
    risk: AdminReviewRiskSummarySchema.optional(),
    media: z.array(AdminGuidedPhotoSummarySchema),
    decisions: z.array(AdminReviewDecisionRecordSchema),
  })
  .strict();
export type AdminListingReviewDetail = z.infer<typeof AdminListingReviewDetailSchema>;

export const AdminListingReviewQueueResponseSchema = z
  .object({
    results: z.array(AdminListingReviewQueueItemSchema),
    nextCursor: z.string().optional(),
  })
  .strict();
export type AdminListingReviewQueueResponse = z.infer<typeof AdminListingReviewQueueResponseSchema>;

export const AdminListingReviewDecisionRequestSchema = z
  .object({
    decision: AdminListingReviewDecisionSchema,
    reasonCode: AdminListingReviewReasonCodeSchema,
    note: z.string().trim().max(1000).optional(),
    expectedVersion: z.number().int().min(1),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.decision === 'approve' && value.reasonCode !== 'meets_policy') {
      context.addIssue({
        code: 'custom',
        path: ['reasonCode'],
        message: 'Approval decisions require meets_policy',
      });
    }
    if (value.decision !== 'approve' && value.reasonCode === 'meets_policy') {
      context.addIssue({
        code: 'custom',
        path: ['reasonCode'],
        message: 'meets_policy is only valid for approvals',
      });
    }
  });
export type AdminListingReviewDecisionRequest = z.infer<
  typeof AdminListingReviewDecisionRequestSchema
>;

export const AdminListingReviewDecisionResponseSchema = z
  .object({
    decision: AdminReviewDecisionRecordSchema,
    listing: AdminReviewDecisionListingDtoSchema,
  })
  .strict();
export type AdminListingReviewDecisionResponse = z.infer<
  typeof AdminListingReviewDecisionResponseSchema
>;

export const ListingMediaListResponseSchema = z
  .object({
    results: z.array(OwnerMediaDtoSchema),
    orderVersion: z.number().int().min(1),
  })
  .strict();
export type ListingMediaListResponse = z.infer<typeof ListingMediaListResponseSchema>;

export const ReorderListingMediaRequestSchema = z
  .object({
    version: z.number().int().min(1),
    orderedMediaIds: z.array(z.string().min(1)).min(1).max(40),
  })
  .strict()
  .refine((input) => new Set(input.orderedMediaIds).size === input.orderedMediaIds.length, {
    message: 'orderedMediaIds must be unique',
    path: ['orderedMediaIds'],
  });
export type ReorderListingMediaRequest = z.infer<typeof ReorderListingMediaRequestSchema>;

export const DeleteListingMediaRequestSchema = z
  .object({
    reason: z.string().trim().max(160).optional(),
  })
  .strict();
export type DeleteListingMediaRequest = z.infer<typeof DeleteListingMediaRequestSchema>;

export const ListingListMineResponseSchema = z
  .object({
    results: z.array(OwnerListingDtoSchema),
    nextCursor: z.string().optional(),
  })
  .strict();
export type ListingListMineResponse = z.infer<typeof ListingListMineResponseSchema>;

export const ListingRequirementsResponseSchema = z
  .object({ matrix: RequiredFieldMatrixSchema })
  .strict();
export type ListingRequirementsResponse = z.infer<typeof ListingRequirementsResponseSchema>;

export type ListingRequiredFieldSource = {
  category?: ListingCategory;
  publisherRole?: PublisherRole;
  title?: string;
  location?: z.infer<typeof ListingLocationDraftSchema>;
  cost?: z.infer<typeof ListingCostDraftSchema>;
  details?: z.infer<typeof ListingDetailsDraftSchema>;
  policies?: z.infer<typeof ListingPoliciesDraftSchema>;
  amenities?: string[];
  zeroBrokerageClaimed?: boolean;
  publisherDeclarationAccepted?: boolean;
  termsAccepted?: boolean;
  guidedPhotoLabels?: string[];
};

export const getListingRequiredFieldMatrix = (category: ListingCategory) =>
  listingRequiredFieldMatrices[category];

export const getMissingListingRequiredFields = (
  listing: ListingRequiredFieldSource,
): MissingField[] => {
  const category = listing.category;
  if (!category) return [toMissingField(rule('category'))];
  return listingRequiredFieldMatrices[category].fields
    .filter((field) => !hasRequiredValue(listing, field.key))
    .map(toMissingField);
};

const toMissingField = (field: RequiredFieldRule): MissingField => ({
  key: field.key,
  labelKey: field.labelKey,
});

const hasRequiredValue = (listing: ListingRequiredFieldSource, key: RequiredFieldKey): boolean => {
  switch (key) {
    case 'category':
      return Boolean(listing.category);
    case 'publisherRole':
      return Boolean(listing.publisherRole);
    case 'title':
      return hasText(listing.title);
    case 'location.address':
      return Boolean(listing.location?.address);
    case 'location.address.city':
      return hasText(listing.location?.address?.city);
    case 'location.address.locality':
      return hasText(listing.location?.address?.locality);
    case 'location.publicLocationLabel':
      return hasText(listing.location?.publicLocationLabel);
    case 'location.publicLocationMode':
      return Boolean(listing.location?.publicLocationMode);
    case 'cost.baseRentRupees':
      return listing.cost?.baseRentRupees !== undefined;
    case 'cost.depositRupees':
      return listing.cost?.depositRupees !== undefined;
    case 'cost.maintenanceRupees':
      return listing.cost?.maintenanceRupees !== undefined;
    case 'cost.mealChargeRupees':
      return listing.cost?.mealChargeRupees !== undefined;
    case 'cost.electricityMethod':
      return Boolean(listing.cost?.electricityMethod);
    case 'cost.waterRupees':
      return listing.cost?.waterRupees !== undefined;
    case 'cost.wifiRupees':
      return listing.cost?.wifiRupees !== undefined;
    case 'details.availabilityDate':
      return hasText(listing.details?.availabilityDate);
    case 'details.minimumStayMonths':
      return listing.details?.minimumStayMonths !== undefined;
    case 'details.noticePeriodDays':
      return listing.details?.noticePeriodDays !== undefined;
    case 'details.furnishing':
      return Boolean(listing.details?.furnishing);
    case 'amenities':
      return hasItems(listing.amenities);
    case 'policies.tenantPreference':
      return hasItems(listing.policies?.tenantPreference);
    case 'policies.houseRules':
      return hasItems(listing.policies?.houseRules);
    case 'zeroBrokerageClaimed':
      return listing.zeroBrokerageClaimed === true;
    case 'publisherDeclaration':
      return listing.publisherDeclarationAccepted === true;
    case 'termsAcceptance':
      return listing.termsAccepted === true;
    case 'photos.requiredGuidedSet':
      return hasItems(listing.guidedPhotoLabels);
    case 'details.roomType':
      return hasText(listing.details?.roomType);
    case 'details.sharingCount':
      return listing.details?.sharingCount !== undefined;
    case 'details.totalBeds':
      return listing.details?.totalBeds !== undefined;
    case 'details.availableBeds':
      return listing.details?.availableBeds !== undefined;
    case 'policies.genderPolicy':
      return Boolean(listing.policies?.genderPolicy);
    case 'policies.meals':
      return Boolean(listing.policies?.meals);
    case 'policies.curfew':
      return hasText(listing.policies?.curfew);
    case 'policies.visitorPolicy':
      return hasText(listing.policies?.visitorPolicy);
    case 'policies.bathroomAccess':
      return Boolean(listing.policies?.bathroomAccess);
    case 'amenities.wifi':
      return includesNormalized(listing.amenities, 'wifi');
    case 'amenities.laundry':
      return includesNormalized(listing.amenities, 'laundry');
    case 'amenities.powerBackup':
      return (
        includesNormalized(listing.amenities, 'power_backup') ||
        includesNormalized(listing.amenities, 'power backup')
      );
    case 'details.bedAvailable':
      return listing.details?.bedAvailable !== undefined;
    case 'policies.cooking':
      return Boolean(listing.policies?.cooking);
    case 'details.roomAvailable':
      return listing.details?.roomAvailable !== undefined;
    case 'details.floor':
      return listing.details?.floor !== undefined;
    case 'details.unitAvailable':
      return listing.details?.unitAvailable !== undefined;
    case 'policies.kitchenSetup':
      return Boolean(listing.policies?.kitchenSetup);
    case 'details.sizeSqFt':
      return listing.details?.sizeSqFt !== undefined;
    case 'policies.utilityChargingMethod':
      return Boolean(listing.policies?.utilityChargingMethod);
    case 'details.bhk':
      return listing.details?.bhk !== undefined;
    case 'details.roomCount':
      return listing.details?.roomCount !== undefined;
    case 'details.bathroomCount':
      return listing.details?.bathroomCount !== undefined;
    case 'policies.familyBachelorPreference':
      return Boolean(listing.policies?.familyBachelorPreference);
    case 'policies.parking':
      return Boolean(listing.policies?.parking);
    case 'details.floorsInHouse':
      return listing.details?.floorsInHouse !== undefined;
  }
};

const hasText = (value: string | undefined) => Boolean(value?.trim());
const hasItems = (value: readonly unknown[] | undefined) => Boolean(value?.length);
const includesNormalized = (values: readonly string[] | undefined, expected: string) =>
  Boolean(values?.some((value) => value.trim().toLowerCase().replaceAll('-', '_') === expected));

export interface OtpProvider {
  startPhoneVerification(input: {
    phoneNumber: string;
    deviceId: string;
  }): Promise<{ requestId: string; resendAvailableAt: string }>;
  verifyIdentityToken(token: string): Promise<{ subject: string; phoneVerified: boolean }>;
}
export interface MapProvider {
  geocode(query: string): Promise<readonly { latitude: number; longitude: number }[]>;
}
export interface MediaProvider {
  createSignedPhotoUpload(input: {
    publicId: string;
    mimeType: string;
    sizeBytes: number;
    uploadBaseUrl?: string;
  }): Promise<SignedListingPhotoUploadResponse>;
  verifySignedUploadParams(input: {
    publicId: string;
    timestamp: number;
    signature: string;
  }): boolean;
  verifyUploadResponse(input: CompleteListingPhotoUploadRequest): boolean;
  inspectPhoto(publicId: string): Promise<{
    provider: MediaProviderName;
    providerAssetId: string;
    publicId: string;
    resourceType: 'image';
    format: ListingPhotoFormat;
    mimeType: ListingPhotoMimeType;
    bytes: number;
    width: number;
    height: number;
    version: number;
  }>;
  deletePhoto(publicId: string): Promise<void>;
  buildDeliveryUrls(publicId: string): { thumbnail: string; display: string };
}
export interface AnalyticsProvider {
  track(event: {
    name: string;
    properties: Readonly<Record<string, string | number | boolean>>;
  }): Promise<void>;
}
export interface CrashReporter {
  capture(error: Error, context: Readonly<Record<string, string>>): void;
}
