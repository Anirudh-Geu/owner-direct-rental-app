import mongoose, { Schema, Types, model, type Model } from 'mongoose';
import type { ListingCategory, ListingState, PublisherRole } from '@rental/contracts';
import type { ListingDraftData, ListingRepository, StoredListing } from './repository.js';

interface PropertyDocument {
  _id: Types.ObjectId;
  ownerId: string;
  managerIds: string[];
  category: ListingCategory;
  publisherRole: PublisherRole;
  status: ListingState;
  draft: ListingDraftData;
  visibility: 'private' | 'public_approx_area';
  version: number;
  createIdempotencyKey?: string;
  location?: {
    approximatePoint?: { type: 'Point'; coordinates: [number, number] };
    city?: string;
    locality?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

interface UnitDocument {
  _id: Types.ObjectId;
  propertyId: string;
  ownerId: string;
  status: 'draft' | 'available' | 'occupied' | 'paused';
  roomType?: string;
  occupancy?: number;
  totalBeds?: number;
  availableBeds?: number;
  version: number;
  availabilityDate?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface PublisherDeclarationDocument {
  _id: Types.ObjectId;
  userId: string;
  propertyId: string;
  publisherRole: PublisherRole;
  declarationTextVersion: string;
  declarationTextHash: string;
  declaredNoBrokerage: boolean;
  acceptedAt: Date;
  ipHash?: string;
  deviceHash?: string;
}

interface AutomatedCheckDocument {
  _id: Types.ObjectId;
  propertyId: string;
  triggeredBy: string;
  trigger: 'submit' | 'edit' | 'renew' | 'report' | 'scheduled';
  result: 'passed_publish' | 'manual_review' | 'changes_required' | 'rejected';
  riskScore: number;
  flags: string[];
  notes: string[];
  createdAt: Date;
}

interface ReviewDecisionDocument {
  _id: Types.ObjectId;
  targetType: 'property' | 'media' | 'report' | 'appeal' | 'user';
  targetId: string;
  reviewerId: string;
  decision:
    | 'approved'
    | 'changes_required'
    | 'rejected'
    | 'hidden'
    | 'suspended'
    | 'restored'
    | 'upheld'
    | 'overturned';
  standardizedReason: string;
  notes?: string;
  linkedDecisionId?: string;
  retainUntil?: Date;
  createdAt: Date;
}

interface ListingAuditEventDocument {
  _id: Types.ObjectId;
  propertyId: string;
  actorId: string;
  action:
    | 'draft_created'
    | 'draft_autosaved'
    | 'state_transition_requested'
    | 'state_transition_rejected';
  fromStatus?: ListingState;
  toStatus?: ListingState;
  version: number;
  correlationId?: string;
  createdAt: Date;
}

const pointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], required: true },
    coordinates: { type: [Number], required: true },
  },
  { _id: false },
);

const propertySchema = new Schema<PropertyDocument>(
  {
    ownerId: { type: String, required: true, index: true },
    managerIds: { type: [String], default: [] },
    category: { type: String, required: true, index: true },
    publisherRole: { type: String, required: true },
    status: { type: String, required: true, index: true },
    draft: { type: Schema.Types.Mixed, required: true },
    visibility: { type: String, required: true, default: 'private' },
    version: { type: Number, required: true, min: 1 },
    createIdempotencyKey: String,
    location: {
      approximatePoint: pointSchema,
      city: String,
      locality: String,
    },
  },
  { timestamps: true, collection: 'properties' },
);
propertySchema.index({ ownerId: 1, status: 1, updatedAt: -1 });
propertySchema.index({ status: 1, category: 1, updatedAt: -1 });
propertySchema.index({ status: 1, 'location.city': 1, category: 1 });
propertySchema.index({ 'location.approximatePoint': '2dsphere' });
propertySchema.index({ ownerId: 1, createIdempotencyKey: 1 }, { unique: true, sparse: true });
propertySchema.index({ _id: 1, ownerId: 1, version: 1 });

const unitSchema = new Schema<UnitDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    ownerId: { type: String, required: true, index: true },
    status: { type: String, required: true, index: true },
    roomType: String,
    occupancy: Number,
    totalBeds: Number,
    availableBeds: Number,
    version: { type: Number, required: true, min: 1 },
    availabilityDate: Date,
  },
  { timestamps: true, collection: 'units' },
);
unitSchema.index({ propertyId: 1, status: 1 });
unitSchema.index({ propertyId: 1, roomType: 1 });
unitSchema.index({ status: 1, availabilityDate: 1, availableBeds: -1 });

const publisherDeclarationSchema = new Schema<PublisherDeclarationDocument>(
  {
    userId: { type: String, required: true, index: true },
    propertyId: { type: String, required: true, index: true },
    publisherRole: { type: String, required: true },
    declarationTextVersion: { type: String, required: true, index: true },
    declarationTextHash: { type: String, required: true },
    declaredNoBrokerage: { type: Boolean, required: true },
    acceptedAt: { type: Date, required: true },
    ipHash: String,
    deviceHash: String,
  },
  { collection: 'publisherDeclarations' },
);

const automatedCheckSchema = new Schema<AutomatedCheckDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    triggeredBy: { type: String, required: true },
    trigger: { type: String, required: true },
    result: { type: String, required: true, index: true },
    riskScore: { type: Number, required: true, min: 0, max: 100 },
    flags: { type: [String], default: [] },
    notes: { type: [String], default: [] },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'automatedCheckRuns' },
);
automatedCheckSchema.index({ propertyId: 1, createdAt: -1 });
automatedCheckSchema.index({ result: 1, riskScore: -1, createdAt: -1 });

const reviewDecisionSchema = new Schema<ReviewDecisionDocument>(
  {
    targetType: { type: String, required: true, index: true },
    targetId: { type: String, required: true, index: true },
    reviewerId: { type: String, required: true, index: true },
    decision: { type: String, required: true, index: true },
    standardizedReason: { type: String, required: true },
    notes: String,
    linkedDecisionId: String,
    retainUntil: Date,
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'reviewDecisions' },
);
reviewDecisionSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
reviewDecisionSchema.index({ reviewerId: 1, createdAt: -1 });
reviewDecisionSchema.index({ retainUntil: 1 });

const listingAuditEventSchema = new Schema<ListingAuditEventDocument>(
  {
    propertyId: { type: String, required: true, index: true },
    actorId: { type: String, required: true, index: true },
    action: { type: String, required: true, index: true },
    fromStatus: String,
    toStatus: String,
    version: { type: Number, required: true },
    correlationId: String,
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'listingAuditEvents' },
);
listingAuditEventSchema.index({ propertyId: 1, createdAt: -1 });
listingAuditEventSchema.index({ actorId: 1, createdAt: -1 });

export const getListingModels = () => ({
  Property:
    (mongoose.models.Property as Model<PropertyDocument> | undefined) ??
    model<PropertyDocument>('Property', propertySchema),
  Unit:
    (mongoose.models.Unit as Model<UnitDocument> | undefined) ??
    model<UnitDocument>('Unit', unitSchema),
  PublisherDeclaration:
    (mongoose.models.PublisherDeclaration as Model<PublisherDeclarationDocument> | undefined) ??
    model<PublisherDeclarationDocument>('PublisherDeclaration', publisherDeclarationSchema),
  AutomatedCheck:
    (mongoose.models.AutomatedCheck as Model<AutomatedCheckDocument> | undefined) ??
    model<AutomatedCheckDocument>('AutomatedCheck', automatedCheckSchema),
  ReviewDecision:
    (mongoose.models.ReviewDecision as Model<ReviewDecisionDocument> | undefined) ??
    model<ReviewDecisionDocument>('ReviewDecision', reviewDecisionSchema),
  ListingAuditEvent:
    (mongoose.models.ListingAuditEvent as Model<ListingAuditEventDocument> | undefined) ??
    model<ListingAuditEventDocument>('ListingAuditEvent', listingAuditEventSchema),
});

export class MongooseListingRepository implements ListingRepository {
  private readonly models = getListingModels();

  async createListing(input: Omit<StoredListing, 'id' | 'createdAt' | 'updatedAt'>) {
    const record = await this.models.Property.create({
      ...input,
      visibility: 'private',
      location: locationIndexFields(input.draft),
    });
    await this.models.ListingAuditEvent.create({
      propertyId: record._id.toString(),
      actorId: input.ownerId,
      action: 'draft_created',
      toStatus: input.status,
      version: input.version,
    });
    return toStoredListing(record.toObject());
  }

  async findListingById(id: string) {
    if (!Types.ObjectId.isValid(id)) return null;
    const record = await this.models.Property.findById(id).lean<PropertyDocument | null>();
    return record ? toStoredListing(record) : null;
  }

  async findListingByCreateIdempotencyKey(ownerId: string, key: string) {
    const record = await this.models.Property.findOne({
      ownerId,
      createIdempotencyKey: key,
    }).lean<PropertyDocument | null>();
    return record ? toStoredListing(record) : null;
  }

  async listListingsForOwner(ownerId: string) {
    const records = await this.models.Property.find({ ownerId })
      .sort({ updatedAt: -1 })
      .lean<PropertyDocument[]>();
    return records.map(toStoredListing);
  }

  async updateListingDraft(
    id: string,
    patch: Parameters<ListingRepository['updateListingDraft']>[1],
  ) {
    if (!Types.ObjectId.isValid(id)) throw new Error('Listing not found');
    const record = await this.models.Property.findByIdAndUpdate(
      id,
      {
        category: patch.category,
        draft: patch.draft,
        location: locationIndexFields(patch.draft),
        version: patch.version,
      },
      { new: true, runValidators: true },
    ).lean<PropertyDocument | null>();
    if (!record) throw new Error('Listing not found');
    await this.models.ListingAuditEvent.create({
      propertyId: id,
      actorId: record.ownerId,
      action: 'draft_autosaved',
      fromStatus: record.status,
      toStatus: record.status,
      version: record.version,
    });
    return toStoredListing(record);
  }
}

export const toStoredListing = (record: PropertyDocument): StoredListing => ({
  id: record._id.toString(),
  ownerId: record.ownerId,
  category: record.category,
  publisherRole: record.publisherRole,
  status: record.status,
  draft: record.draft,
  version: record.version,
  ...(record.createIdempotencyKey ? { createIdempotencyKey: record.createIdempotencyKey } : {}),
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const locationIndexFields = (draft: ListingDraftData): PropertyDocument['location'] => {
  const coordinates = draft.location?.approximateGeo
    ? ([draft.location.approximateGeo.longitude, draft.location.approximateGeo.latitude] as [
        number,
        number,
      ])
    : undefined;
  return {
    ...(coordinates ? { approximatePoint: { type: 'Point', coordinates } } : {}),
    ...(draft.location?.address?.city ? { city: draft.location.address.city } : {}),
    ...(draft.location?.address?.locality ? { locality: draft.location.address.locality } : {}),
  };
};
