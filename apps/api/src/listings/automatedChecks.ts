import {
  type AutomatedListingCheckDecision,
  getMissingListingRequiredFields,
  type AutomatedListingCheckProvider,
  type AutomatedListingCheckReasonCode,
} from '@rental/contracts';

const requiredPhotoLabels = ['cover', 'room', 'bathroom', 'exterior'] as const;
const brokeragePattern = /\b(brokerage|broker|commission|service\s*fee|agent)\b/i;
const prohibitedPattern =
  /\b(fake|forged|scam|fraud|discriminat(?:e|ion)|caste|religion only)\b/i;
const documentEvidencePattern =
  /\b(aadhaar|registry|ownership proof|identity document|property-control|electricity bill|tax receipt|lease agreement|authorization document)\b/i;
const contactInfoPattern =
  /(?:\+?\d[\d\s().-]{7,}\d)|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

export class DeterministicAutomatedListingCheckProvider
  implements AutomatedListingCheckProvider
{
  async run(input: Parameters<AutomatedListingCheckProvider['run']>[0]) {
    const reasonCodes = new Set<AutomatedListingCheckReasonCode>();
    const messages: string[] = [];
    const missingFields = getMissingListingRequiredFields(input.listing);
    if (missingFields.length > 0) {
      reasonCodes.add('required_fields_missing');
      messages.push('Required listing fields are missing.');
    }

    const labels = new Set(input.media.map((asset) => asset.guidedLabel).filter(Boolean));
    const hasRequiredLabels =
      requiredPhotoLabels.every((label) => labels.has(label)) &&
      (labels.has('kitchen') || labels.has('common_area'));
    if (!hasRequiredLabels) {
      reasonCodes.add('required_photos_missing');
      messages.push('Required guided listing photos are missing.');
    }

    const text = [
      input.listing.title,
      input.listing.location?.neighborhoodNotes,
      ...(input.listing.policies?.houseRules ?? []),
      ...(input.listing.amenities ?? []),
    ]
      .filter((value): value is string => typeof value === 'string')
      .join('\n');

    if (brokeragePattern.test(text)) reasonCodes.add('brokerage_language_detected');
    if (prohibitedPattern.test(text)) reasonCodes.add('prohibited_text_detected');
    if (documentEvidencePattern.test(text)) reasonCodes.add('document_evidence_field_detected');
    if (contactInfoPattern.test(text)) reasonCodes.add('contact_info_in_text');

    const cost = input.listing.cost;
    if (
      cost?.baseRentRupees !== undefined &&
      (cost.baseRentRupees < 500 || cost.baseRentRupees > 500_000)
    ) {
      reasonCodes.add('invalid_numeric_values');
      messages.push('Rental values need correction before submission.');
    }
    if (
      cost?.depositRupees !== undefined &&
      cost.baseRentRupees !== undefined &&
      cost.depositRupees > cost.baseRentRupees * 12
    ) {
      reasonCodes.add('invalid_numeric_values');
      messages.push('Deposit is implausibly high for the stated rent.');
    }

    const details = input.listing.details;
    if (
      details?.availableBeds !== undefined &&
      details.totalBeds !== undefined &&
      details.availableBeds > details.totalBeds
    ) {
      reasonCodes.add('inconsistent_category_details');
      messages.push('Available beds cannot exceed total beds.');
    }
    if (
      details?.floor !== undefined &&
      details.totalFloors !== undefined &&
      details.floor > details.totalFloors
    ) {
      reasonCodes.add('inconsistent_category_details');
      messages.push('Floor cannot exceed total floors.');
    }

    if (
      input.media.some((asset) => asset.width < 320 || asset.height < 240) ||
      input.media.some((asset) => Math.max(asset.width / asset.height, asset.height / asset.width) > 4)
    ) {
      reasonCodes.add('photo_metadata_issue');
    }

    if (input.duplicateSignals.exactFingerprintMatches > 0) {
      reasonCodes.add('duplicate_listing_signal');
    }
    if (input.duplicateSignals.recentSubmissionAttemptsLastHour >= 5) {
      reasonCodes.add('repeated_submission_signal');
    }

    const blockingCodes: AutomatedListingCheckReasonCode[] = [
      'required_fields_missing',
      'required_photos_missing',
      'invalid_numeric_values',
      'inconsistent_category_details',
    ];
    const decision: AutomatedListingCheckDecision = [...reasonCodes].some((code) =>
      blockingCodes.includes(code),
    )
      ? 'changes_required'
      : reasonCodes.size > 0
        ? 'manual_review'
        : 'passed_publish';

    if (decision === 'passed_publish') messages.push('Listing passed deterministic checks.');
    if (decision === 'manual_review') messages.push('Listing needs manual review before publication.');

    return {
      decision,
      reasonCodes: [...reasonCodes],
      messages,
      evidence: {
        missingFieldKeys: missingFields.map((field) => field.key),
        guidedPhotoLabels: [...labels],
        exactFingerprintMatches: input.duplicateSignals.exactFingerprintMatches,
        recentSubmissionAttemptsLastHour: input.duplicateSignals.recentSubmissionAttemptsLastHour,
      },
    };
  }
}
