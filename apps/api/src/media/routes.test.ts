import { parseEnvironment } from '@rental/config';
import { AdminMediaDtoSchema, OwnerMediaDtoSchema, PublicMediaDtoSchema } from '@rental/contracts';
import { Types } from 'mongoose';
import { rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { InMemoryListingRepository } from '../listings/memoryRepository.js';
import { FakeMediaProvider } from './fakeProvider.js';
import { LocalDevelopmentMediaProvider } from './localDevelopmentProvider.js';
import { InMemoryMediaRepository } from './memoryRepository.js';
import { getMediaModels, toStoredMediaAsset } from './mongooseRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Test',
  MONGODB_URI: 'mongodb://unused',
  CORS_ORIGINS: 'http://localhost',
  AUTH_PROVIDER: 'development',
  DEV_AUTH_ENABLED: 'true',
  LOG_LEVEL: 'fatal',
  RATE_LIMIT_WINDOW_MS: '60000',
  RATE_LIMIT_MAX: '500',
  OTP_PHONE_MAX_PER_WINDOW: '10',
  OTP_DEVICE_MAX_PER_WINDOW: '10',
  OTP_IP_MAX_PER_WINDOW: '10',
  OTP_RESEND_COOLDOWN_MS: '1',
  CLOUDINARY_UPLOAD_FOLDER: 'test-media',
  CLOUDINARY_SIGNATURE_TTL_SECONDS: '300',
  MEDIA_MAX_BYTES: '1000',
  MEDIA_MAX_PHOTOS_PER_LISTING: '2',
});

const localMediaEnv = (storageDir: string) =>
  parseEnvironment({
    APP_ENV: 'test',
    APP_NAME: 'Test',
    MONGODB_URI: 'mongodb://unused',
    CORS_ORIGINS: 'http://localhost',
    AUTH_PROVIDER: 'development',
    DEV_AUTH_ENABLED: 'true',
    LOG_LEVEL: 'fatal',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_MAX: '500',
    OTP_PHONE_MAX_PER_WINDOW: '10',
    OTP_DEVICE_MAX_PER_WINDOW: '10',
    OTP_IP_MAX_PER_WINDOW: '10',
    OTP_RESEND_COOLDOWN_MS: '1',
    CLOUDINARY_UPLOAD_FOLDER: 'test-media',
    CLOUDINARY_SIGNATURE_TTL_SECONDS: '300',
    MEDIA_LOCAL_STORAGE_DIR: storageDir,
    MEDIA_MAX_BYTES: '1000',
    MEDIA_MAX_PHOTOS_PER_LISTING: '2',
  });

const createMediaTestApp = () => {
  const listingRepository = new InMemoryListingRepository();
  const mediaRepository = new InMemoryMediaRepository();
  const provider = new FakeMediaProvider({
    ttlSeconds: env.CLOUDINARY_SIGNATURE_TTL_SECONDS,
    maxBytes: env.MEDIA_MAX_BYTES,
  });
  return {
    app: createApp(
      env,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listingRepository,
      mediaRepository,
      provider,
    ),
    listingRepository,
    mediaRepository,
    provider,
  };
};

const createLocalMediaTestApp = () => {
  const storageDir = resolve(tmpdir(), `rental-local-media-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const localEnv = localMediaEnv(storageDir);
  const listingRepository = new InMemoryListingRepository();
  const mediaRepository = new InMemoryMediaRepository();
  const provider = new LocalDevelopmentMediaProvider(localEnv);
  return {
    app: createApp(
      localEnv,
      new DevelopmentAuthenticationProvider('test', true),
      new InMemoryAuthRepository(),
      listingRepository,
      mediaRepository,
      provider,
    ),
    cleanup: () => rmSync(storageDir, { recursive: true, force: true }),
  };
};

const token = (id: string, role: 'seeker' | 'owner' | 'pg_manager' = 'owner') =>
  `Bearer dev:${id}:${role}:+1555555${id.padStart(4, '0')}`;

const activateUser = async (
  app: ReturnType<typeof createMediaTestApp>['app'],
  auth: string,
  activeRole: 'seeker' | 'owner' | 'pg_manager',
) => {
  await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole,
      device: { deviceId: `device-media-${activeRole}-${auth.slice(-6)}`, platform: 'android' },
    });
  if (activeRole !== 'seeker') {
    await request(app)
      .post('/api/v1/me/age-declaration')
      .set('Authorization', auth)
      .send({ confirmed18: true, consentVersion: 'age-v1' });
  }
};

const createDraft = async (
  app: ReturnType<typeof createMediaTestApp>['app'],
  auth: string,
  category = 'flat',
) => {
  const created = await request(app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send({ category, title: 'Photo draft' });
  expect(created.status).toBe(201);
  return created.body.data.listing as { id: string };
};

const signPhoto = async (
  app: ReturnType<typeof createMediaTestApp>['app'],
  auth: string,
  listingId: string,
) => {
  const signed = await request(app)
    .post(`/api/v1/listings/${listingId}/media/sign`)
    .set('Authorization', auth)
    .send({
      fileName: 'room.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 900,
      guidedLabel: 'room',
    });
  expect(signed.status).toBe(200);
  return signed.body.data.upload as {
    publicId: string;
    params: { timestamp: number; signature: string };
  };
};

const completePhoto = async (
  context: ReturnType<typeof createMediaTestApp>,
  auth: string,
  listingId: string,
  overrides: Partial<{
    publicId: string;
    signedUploadTimestamp: number;
    signedUploadSignature: string;
    signature: string;
    mimeType: string;
    format: string;
    bytes: number;
    width: number;
    height: number;
  }> = {},
) => {
  const upload = await signPhoto(context.app, auth, listingId);
  const publicId = overrides.publicId ?? upload.publicId;
  const version = 123;
  context.provider.seedResource({
    publicId,
    version,
    format: (overrides.format ?? 'jpg') as 'jpg',
    mimeType: (overrides.mimeType ?? 'image/jpeg') as 'image/jpeg',
    bytes: overrides.bytes ?? 900,
    width: overrides.width ?? 1200,
    height: overrides.height ?? 800,
  });
  return request(context.app)
    .post(`/api/v1/listings/${listingId}/media/complete`)
    .set('Authorization', auth)
    .send({
      publicId,
      version,
      signature: overrides.signature ?? context.provider.uploadResponseSignature(publicId, version),
      signedUploadTimestamp: overrides.signedUploadTimestamp ?? upload.params.timestamp,
      signedUploadSignature: overrides.signedUploadSignature ?? upload.params.signature,
      resourceType: 'image',
      format: overrides.format ?? 'jpg',
      mimeType: overrides.mimeType ?? 'image/jpeg',
      bytes: overrides.bytes ?? 900,
      width: overrides.width ?? 1200,
      height: overrides.height ?? 800,
      guidedLabel: 'room',
    });
};

describe('Phase 3B private listing media API', () => {
  it('allows owners and PG managers to request signed uploads', async () => {
    for (const [id, role] of [
      ['301', 'owner'],
      ['302', 'pg_manager'],
    ] as const) {
      const context = createMediaTestApp();
      const auth = token(id, role);
      await activateUser(context.app, auth, role);
      const draft = await createDraft(context.app, auth);

      const signed = await signPhoto(context.app, auth, draft.id);

      expect(signed.publicId).toContain(`/listing-photos/${draft.id}/`);
      expect(JSON.stringify(signed)).not.toContain('secret');
    }
  });

  it('uses a LAN-reachable local upload target and serves finalized media in development', async () => {
    const context = createLocalMediaTestApp();
    try {
      const auth = token('315', 'owner');
      await activateUser(context.app, auth, 'owner');
      const draft = await createDraft(context.app, auth);
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR42mP8z8BQDwAFgwJ/lm2avgAAAABJRU5ErkJggg==',
        'base64',
      );
      const signed = await request(context.app)
        .post(`/api/v1/listings/${draft.id}/media/sign`)
        .set('Authorization', auth)
        .set('Host', '192.168.1.25:3000')
        .send({
          fileName: 'room.png',
          mimeType: 'image/png',
          sizeBytes: png.length,
          guidedLabel: 'room',
        });

      expect(signed.status).toBe(200);
      expect(signed.body.data.upload.uploadUrl).toBe(
        'http://192.168.1.25:3000/api/v1/media/local-upload',
      );
      expect(signed.body.data.upload.uploadUrl).not.toMatch(/localhost|127\.0\.0\.1|cloudinary\.test/);

      const upload = signed.body.data.upload as {
        publicId: string;
        params: {
          apiKey: string;
          timestamp: number;
          signature: string;
          publicId: string;
          overwrite: false;
          uniqueFilename: false;
          useFilename: false;
        };
      };
      const providerUpload = await request(context.app)
        .post('/api/v1/media/local-upload')
        .set('Host', '192.168.1.25:3000')
        .field('api_key', upload.params.apiKey)
        .field('timestamp', String(upload.params.timestamp))
        .field('signature', upload.params.signature)
        .field('public_id', upload.params.publicId)
        .field('overwrite', String(upload.params.overwrite))
        .field('unique_filename', String(upload.params.uniqueFilename))
        .field('use_filename', String(upload.params.useFilename))
        .attach('file', png, { filename: 'room.png', contentType: 'image/png' });

      expect(providerUpload.status).toBe(201);
      const completed = await request(context.app)
        .post(`/api/v1/listings/${draft.id}/media/complete`)
        .set('Authorization', auth)
        .send({
          publicId: providerUpload.body.public_id,
          version: providerUpload.body.version,
          signature: providerUpload.body.signature,
          signedUploadTimestamp: upload.params.timestamp,
          signedUploadSignature: upload.params.signature,
          resourceType: 'image',
          format: 'png',
          mimeType: 'image/png',
          bytes: png.length,
          width: 1,
          height: 1,
          guidedLabel: 'room',
        });
      const list = await request(context.app)
        .get(`/api/v1/listings/${draft.id}/media`)
        .set('Authorization', auth);
      const assetUrl = new URL(completed.body.data.media.urls.thumbnail);
      const served = await request(context.app).get(assetUrl.pathname);

      expect(completed.status).toBe(201);
      expect(list.body.data.results[0].urls.thumbnail).toContain('/api/v1/media/local-assets/');
      expect(served.status).toBe(200);
      expect(served.header['content-type']).toContain('image/png');
    } finally {
      context.cleanup();
    }
  });

  it('rejects unsigned local development uploads', async () => {
    const context = createLocalMediaTestApp();
    try {
      const rejected = await request(context.app)
        .post('/api/v1/media/local-upload')
        .field('timestamp', String(Math.floor(Date.now() / 1000)))
        .field('signature', 'bad-signature')
        .field('public_id', 'test-media/listing-photos/listing/photo')
        .field('overwrite', 'false')
        .field('unique_filename', 'false')
        .field('use_filename', 'false')
        .attach('file', Buffer.from('not-image'), {
          filename: 'room.jpg',
          contentType: 'image/jpeg',
        });

      expect(rejected.status).toBe(400);
      expect(rejected.body.error.code).toBe('UPLOAD_REJECTED');
    } finally {
      context.cleanup();
    }
  });

  it('rejects seekers and unauthenticated callers', async () => {
    const context = createMediaTestApp();
    const owner = token('303', 'owner');
    const seeker = token('304', 'seeker');
    await activateUser(context.app, owner, 'owner');
    await activateUser(context.app, seeker, 'seeker');
    const draft = await createDraft(context.app, owner);

    const unauthenticated = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .send({ fileName: 'room.jpg', mimeType: 'image/jpeg', sizeBytes: 900 });
    const seekerResponse = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .set('Authorization', seeker)
      .send({ fileName: 'room.jpg', mimeType: 'image/jpeg', sizeBytes: 900 });

    expect(unauthenticated.status).toBe(401);
    expect(seekerResponse.status).toBe(403);
  });

  it('returns 404 for cross-owner media access', async () => {
    const context = createMediaTestApp();
    const ownerA = token('305', 'owner');
    const ownerB = token('306', 'owner');
    await activateUser(context.app, ownerA, 'owner');
    await activateUser(context.app, ownerB, 'owner');
    const draft = await createDraft(context.app, ownerA);

    const denied = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', ownerB);

    expect(denied.status).toBe(404);
    expect(denied.body.error.code).toBe('NOT_FOUND');
  });

  it('rejects media changes for non-draft listings', async () => {
    const context = createMediaTestApp();
    const auth = token('307', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);
    context.listingRepository.setListingStatusForTest(draft.id, 'live');

    const response = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .set('Authorization', auth)
      .send({ fileName: 'room.jpg', mimeType: 'image/jpeg', sizeBytes: 900 });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('STATE_CONFLICT');
  });

  it('rejects expired or invalid upload signatures', async () => {
    const context = createMediaTestApp();
    const auth = token('308', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);
    const upload = await signPhoto(context.app, auth, draft.id);
    const oldTimestamp = Math.floor(Date.now() / 1000) - 1000;

    const expired = await completePhoto(context, auth, draft.id, {
      publicId: upload.publicId,
      signedUploadTimestamp: oldTimestamp,
      signedUploadSignature: context.provider.signedUploadSignature(upload.publicId, oldTimestamp),
    });
    const invalid = await completePhoto(context, auth, draft.id, {
      signedUploadSignature: 'x'.repeat(40),
    });

    expect(expired.status).toBe(400);
    expect(expired.body.error.code).toBe('UPLOAD_REJECTED');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('UPLOAD_REJECTED');
  });

  it('rejects forged public IDs outside the listing folder', async () => {
    const context = createMediaTestApp();
    const auth = token('309', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);
    const timestamp = Math.floor(Date.now() / 1000);
    const forgedPublicId = 'test-media/listing-photos/other-listing/asset';

    const response = await completePhoto(context, auth, draft.id, {
      publicId: forgedPublicId,
      signedUploadTimestamp: timestamp,
      signedUploadSignature: context.provider.signedUploadSignature(forgedPublicId, timestamp),
    });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('UPLOAD_REJECTED');
  });

  it('rejects unsupported raster metadata, video, PDF, SVG and oversized assets', async () => {
    const context = createMediaTestApp();
    const auth = token('310', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);

    const svg = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .set('Authorization', auth)
      .send({ fileName: 'vector.svg', mimeType: 'image/svg+xml', sizeBytes: 100 });
    const pdf = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .set('Authorization', auth)
      .send({ fileName: 'doc.pdf', mimeType: 'application/pdf', sizeBytes: 100 });
    const video = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .set('Authorization', auth)
      .send({ fileName: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 100 });
    const oversized = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/sign`)
      .set('Authorization', auth)
      .send({ fileName: 'huge.jpg', mimeType: 'image/jpeg', sizeBytes: 1001 });
    const unsupportedFormat = await completePhoto(context, auth, draft.id, {
      format: 'gif',
      mimeType: 'image/jpeg',
    });

    expect(svg.status).toBe(400);
    expect(pdf.status).toBe(400);
    expect(video.status).toBe(400);
    expect(oversized.body.error.code).toBe('UPLOAD_REJECTED');
    expect(unsupportedFormat.status).toBe(400);
  });

  it('rejects invalid dimensions and metadata mismatches after provider inspection', async () => {
    const context = createMediaTestApp();
    const auth = token('311', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);

    const invalidDimensions = await completePhoto(context, auth, draft.id, { width: 0 });
    const upload = await signPhoto(context.app, auth, draft.id);
    context.provider.seedResource({
      publicId: upload.publicId,
      version: 123,
      format: 'jpg',
      mimeType: 'image/jpeg',
      bytes: 900,
      width: 1200,
      height: 800,
    });
    const mismatch = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/complete`)
      .set('Authorization', auth)
      .send({
        publicId: upload.publicId,
        version: 123,
        signature: context.provider.uploadResponseSignature(upload.publicId, 123),
        signedUploadTimestamp: upload.params.timestamp,
        signedUploadSignature: upload.params.signature,
        resourceType: 'image',
        format: 'jpg',
        mimeType: 'image/jpeg',
        bytes: 800,
        width: 1200,
        height: 800,
      });

    expect(invalidDimensions.status).toBe(400);
    expect(mismatch.status).toBe(400);
  });

  it('enforces max photos and makes duplicate completion idempotent', async () => {
    const context = createMediaTestApp();
    const auth = token('312', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);
    const upload = await signPhoto(context.app, auth, draft.id);
    context.provider.seedResource({
      publicId: upload.publicId,
      version: 123,
      format: 'jpg',
      mimeType: 'image/jpeg',
      bytes: 900,
      width: 1200,
      height: 800,
    });
    const completionBody = {
      publicId: upload.publicId,
      version: 123,
      signature: context.provider.uploadResponseSignature(upload.publicId, 123),
      signedUploadTimestamp: upload.params.timestamp,
      signedUploadSignature: upload.params.signature,
      resourceType: 'image',
      format: 'jpg',
      mimeType: 'image/jpeg',
      bytes: 900,
      width: 1200,
      height: 800,
    };
    const first = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/complete`)
      .set('Authorization', auth)
      .send(completionBody);
    const duplicate = await request(context.app)
      .post(`/api/v1/listings/${draft.id}/media/complete`)
      .set('Authorization', auth)
      .send(completionBody);
    const second = await completePhoto(context, auth, draft.id);
    const third = await completePhoto(context, auth, draft.id);
    const list = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);

    expect(first.status).toBe(201);
    expect(duplicate.status).toBe(201);
    expect(duplicate.body.data.media.id).toBe(first.body.data.media.id);
    expect(second.status).toBe(201);
    expect(third.status).toBe(400);
    expect(third.body.error.code).toBe('UPLOAD_REJECTED');
    expect(list.body.data.results).toHaveLength(2);
  });

  it('reorders atomically and rejects stale reorder versions', async () => {
    const context = createMediaTestApp();
    const auth = token('313', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);
    const first = await completePhoto(context, auth, draft.id);
    const second = await completePhoto(context, auth, draft.id);
    const list = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);

    const reordered = await request(context.app)
      .patch(`/api/v1/listings/${draft.id}/media/order`)
      .set('Authorization', auth)
      .send({
        version: list.body.data.orderVersion,
        orderedMediaIds: [second.body.data.media.id, first.body.data.media.id],
      });
    const stale = await request(context.app)
      .patch(`/api/v1/listings/${draft.id}/media/order`)
      .set('Authorization', auth)
      .send({
        version: list.body.data.orderVersion,
        orderedMediaIds: [first.body.data.media.id, second.body.data.media.id],
      });

    expect(reordered.status).toBe(200);
    expect(reordered.body.data.results[0].id).toBe(second.body.data.media.id);
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('keeps deletion retry safe when provider deletion temporarily fails', async () => {
    const context = createMediaTestApp();
    const auth = token('314', 'owner');
    await activateUser(context.app, auth, 'owner');
    const draft = await createDraft(context.app, auth);
    const completed = await completePhoto(context, auth, draft.id);
    context.provider.failDeletes = true;

    const failed = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${completed.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-media-314')
      .send({ reason: 'owner removed photo' });
    context.provider.failDeletes = false;
    const retry = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${completed.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-media-314')
      .send({ reason: 'owner removed photo' });
    const replay = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${completed.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-media-314')
      .send({ reason: 'owner removed photo' });

    expect(failed.status).toBe(503);
    expect(retry.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(context.provider.deletedPublicIds).toHaveLength(1);
  });

  it('excludes provider secrets and private metadata from owner/public DTOs', async () => {
    const parsed = OwnerMediaDtoSchema.parse({
      id: 'media-1',
      listingId: 'listing-1',
      guidedLabel: 'room',
      sortOrder: 0,
      status: 'ready',
      mimeType: 'image/jpeg',
      format: 'jpg',
      bytes: 900,
      width: 1200,
      height: 800,
      urls: {
        thumbnail: 'https://res.cloudinary.test/thumb',
        display: 'https://res.cloudinary.test/display',
      },
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    expect(JSON.stringify(parsed)).not.toMatch(/apiSecret|providerAssetId|publicId|moderation/i);
    expect(PublicMediaDtoSchema.safeParse({ ...parsed, providerAssetId: 'asset' }).success).toBe(
      false,
    );
    expect(
      AdminMediaDtoSchema.safeParse({
        ...parsed,
        provider: 'cloudinary',
        providerAssetId: 'asset',
        publicId: 'folder/id',
      }).success,
    ).toBe(true);
  });
});

describe('Phase 3B media persistence helpers', () => {
  it('uses cached Mongoose media models and normalizes media assets', () => {
    const first = getMediaModels();
    const second = getMediaModels();
    const id = new Types.ObjectId();
    const normalized = toStoredMediaAsset({
      _id: id,
      listingId: 'listing-1',
      ownerId: 'owner-1',
      provider: 'cloudinary',
      providerAssetId: 'asset-1',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      format: 'jpg',
      mimeType: 'image/jpeg',
      bytes: 900,
      width: 1200,
      height: 800,
      guidedLabel: 'room',
      slot: 0,
      sortOrder: 0,
      status: 'ready',
      version: 1,
      orderVersion: 2,
      createdAt: new Date('2026-09-16T00:00:00.000Z'),
      updatedAt: new Date('2026-09-16T00:00:00.000Z'),
    });

    expect(first.MediaAsset).toBe(second.MediaAsset);
    expect(normalized).toMatchObject({
      id: id.toString(),
      provider: 'cloudinary',
      resourceType: 'image',
      guidedLabel: 'room',
    });
  });

  it('defines media indexes and enum validators', () => {
    const schema = getMediaModels().MediaAsset.schema;
    const indexes = schema.indexes().map(([fields]) => fields);

    expect(schema.path('provider').options.enum).toEqual(['cloudinary', 'memory']);
    expect(schema.path('resourceType').options.enum).toEqual(['image']);
    expect(schema.path('format').options.enum).toContain('webp');
    expect(schema.path('mimeType').options.enum).toContain('image/avif');
    expect(schema.path('guidedLabel').options.enum).toContain('common_area');
    expect(schema.path('status').options.enum).toContain('delete_pending');
    expect(indexes).toEqual(expect.arrayContaining([{ listingId: 1, sortOrder: 1, status: 1 }]));
    expect(indexes).toEqual(expect.arrayContaining([{ provider: 1, publicId: 1 }]));
  });

  it('does not add document upload contracts or routes', () => {
    const contracts = readFileSync(
      resolve(process.cwd(), '../../packages/contracts/src/index.ts'),
      'utf8',
    );
    const routes = readFileSync(resolve(process.cwd(), 'src/media/routes.ts'), 'utf8');
    expect(`${contracts}\n${routes}`).not.toMatch(
      /aadhaar|registry|lease|tax receipt|electricity bill|ownership document|identity document|property-control/i,
    );
  });
});
