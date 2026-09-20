import { parseEnvironment } from '@rental/config';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { DevelopmentAuthenticationProvider } from '../auth/development.js';
import { InMemoryAuthRepository } from '../auth/memoryRepository.js';
import { getListingModels, MongooseListingRepository } from '../listings/mongooseRepository.js';
import { FakeMediaProvider } from './fakeProvider.js';
import { getMediaModels, MongooseMediaRepository } from './mongooseRepository.js';

const env = parseEnvironment({
  APP_ENV: 'test',
  APP_NAME: 'Mongo Media Test',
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

let replSet: MongoMemoryReplSet | undefined;

const createMongoMediaTestApp = (
  mediaRepository = new MongooseMediaRepository(),
) => {
  const listingRepository = new MongooseListingRepository();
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
    provider,
    mediaRepository,
  };
};

const token = (id: string) => `Bearer dev:${id}:owner:+1555999${id.padStart(4, '0')}`;

const activateOwner = async (
  app: ReturnType<typeof createMongoMediaTestApp>['app'],
  auth: string,
) => {
  await request(app)
    .post('/api/v1/session')
    .set('Authorization', auth)
    .send({
      activeRole: 'owner',
      device: { deviceId: `mongo-media-${auth.slice(-6)}`, platform: 'android' },
    });
  await request(app)
    .post('/api/v1/me/age-declaration')
    .set('Authorization', auth)
    .send({ confirmed18: true, consentVersion: 'age-v1' });
};

const createDraft = async (
  app: ReturnType<typeof createMongoMediaTestApp>['app'],
  auth: string,
) => {
  const created = await request(app)
    .post('/api/v1/listings')
    .set('Authorization', auth)
    .send({ category: 'flat', title: 'Mongo photo draft' });
  expect(created.status).toBe(201);
  return created.body.data.listing as { id: string };
};

const signPhoto = async (
  app: ReturnType<typeof createMongoMediaTestApp>['app'],
  auth: string,
  listingId: string,
) => {
  const signed = await request(app)
    .post(`/api/v1/listings/${listingId}/media/sign`)
    .set('Authorization', auth)
    .send({ fileName: 'room.jpg', mimeType: 'image/jpeg', sizeBytes: 900 });
  expect(signed.status).toBe(200);
  return signed.body.data.upload as {
    publicId: string;
    params: { timestamp: number; signature: string };
  };
};

const completionBodyForUpload = (
  provider: FakeMediaProvider,
  upload: Awaited<ReturnType<typeof signPhoto>>,
) => {
  const version = 123;
  provider.seedResource({
    publicId: upload.publicId,
    version,
    format: 'jpg',
    mimeType: 'image/jpeg',
    bytes: 900,
    width: 1200,
    height: 800,
  });
  return {
    publicId: upload.publicId,
    version,
    signature: provider.uploadResponseSignature(upload.publicId, version),
    signedUploadTimestamp: upload.params.timestamp,
    signedUploadSignature: upload.params.signature,
    resourceType: 'image',
    format: 'jpg',
    mimeType: 'image/jpeg',
    bytes: 900,
    width: 1200,
    height: 800,
  };
};

const completeNewPhoto = async (
  context: ReturnType<typeof createMongoMediaTestApp>,
  auth: string,
  listingId: string,
) => {
  const upload = await signPhoto(context.app, auth, listingId);
  return request(context.app)
    .post(`/api/v1/listings/${listingId}/media/complete`)
    .set('Authorization', auth)
    .send(completionBodyForUpload(context.provider, upload));
};

const deleteRequestBody = { reason: 'owner removed photo' };

const deleteFingerprintForTest = (input: {
  ownerId: string;
  listingId: string;
  mediaId: string;
}) =>
  createHash('sha256')
    .update(
      stableJson({
        method: 'DELETE',
        ownerId: input.ownerId,
        listingId: input.listingId,
        mediaId: input.mediaId,
        body: deleteRequestBody,
      }),
    )
    .digest('hex');

const stableJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

const readMediaState = async (listingId: string, ownerId: string) => {
  const models = getMediaModels();
  return models.MediaListingState.findOne({ listingId, ownerId }).lean<{
    activeCount: number;
    orderVersion: number;
  } | null>();
};

const readMediaAsset = async (mediaId: string) => {
  const models = getMediaModels();
  return models.MediaAsset.findById(mediaId).lean<{
    ownerId: string;
    status: string;
    sortOrder: number;
    orderVersion: number;
  } | null>();
};

beforeAll(async () => {
  const binaryCacheDir = join(process.cwd(), '.tmp', 'mongodb-binaries');
  await mkdir(binaryCacheDir, { recursive: true });
  process.env.MONGOMS_DOWNLOAD_DIR = binaryCacheDir;
  process.env.MONGOMS_PREFER_GLOBAL_PATH = 'false';
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  await mongoose.connect(replSet.getUri('media-concurrency'));
  const models = getMediaModels();
  const listingModels = getListingModels();
  await Promise.all([
    models.MediaAsset.syncIndexes(),
    models.MediaListingState.syncIndexes(),
    models.MediaDeleteIdempotency.syncIndexes(),
    listingModels.Property.syncIndexes(),
    listingModels.ListingAuditEvent.syncIndexes(),
  ]);
}, 300_000);

beforeEach(async () => {
  const models = getMediaModels();
  const listingModels = getListingModels();
  await Promise.all([
    models.MediaAsset.deleteMany({}),
    models.MediaListingState.deleteMany({}),
    models.MediaDeleteIdempotency.deleteMany({}),
    listingModels.Property.deleteMany({}),
    listingModels.ListingAuditEvent.deleteMany({}),
  ]);
});

afterAll(async () => {
  await mongoose.disconnect();
  await replSet?.stop();
});

describe('Phase 3B Mongo-backed media concurrency', () => {
  it('does not exceed the photo limit under parallel completions', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('701');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const bodies = await Promise.all(
      Array.from({ length: 5 }, async () =>
        completionBodyForUpload(context.provider, await signPhoto(context.app, auth, draft.id)),
      ),
    );

    const responses = await Promise.all(
      bodies.map((body) =>
        request(context.app)
          .post(`/api/v1/listings/${draft.id}/media/complete`)
          .set('Authorization', auth)
          .send(body),
      ),
    );
    const list = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);

    expect(responses.filter((response) => response.status === 201)).toHaveLength(2);
    expect(responses.filter((response) => response.status === 400)).toHaveLength(3);
    expect(list.body.data.results).toHaveLength(2);
  });

  it('returns one canonical media record for parallel completion of the same provider asset', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('702');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const upload = await signPhoto(context.app, auth, draft.id);
    const body = completionBodyForUpload(context.provider, upload);

    const [first, second] = await Promise.all([
      request(context.app)
        .post(`/api/v1/listings/${draft.id}/media/complete`)
        .set('Authorization', auth)
        .send(body),
      request(context.app)
        .post(`/api/v1/listings/${draft.id}/media/complete`)
        .set('Authorization', auth)
        .send(body),
    ]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body.data.media.id).toBe(first.body.data.media.id);
  });

  it('keeps sort orders unique and deterministic after deletion followed by upload', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('703');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const first = await completeNewPhoto(context, auth, draft.id);
    await completeNewPhoto(context, auth, draft.id);

    const deleted = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${first.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-sort-703')
      .send({ reason: 'owner removed photo' });
    const replacement = await completeNewPhoto(context, auth, draft.id);
    const list = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);

    expect(deleted.status).toBe(200);
    expect(replacement.status).toBe(201);
    expect(list.body.data.results.map((media: { sortOrder: number }) => media.sortOrder)).toEqual([
      0, 1,
    ]);
  });

  it('rejects stale reorder versions after create and delete mutations', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('704');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const first = await completeNewPhoto(context, auth, draft.id);
    const initialList = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);
    const second = await completeNewPhoto(context, auth, draft.id);

    const staleAfterCreate = await request(context.app)
      .patch(`/api/v1/listings/${draft.id}/media/order`)
      .set('Authorization', auth)
      .send({
        version: initialList.body.data.orderVersion,
        orderedMediaIds: [first.body.data.media.id],
      });
    const currentList = await request(context.app)
      .get(`/api/v1/listings/${draft.id}/media`)
      .set('Authorization', auth);
    await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${second.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-stale-704')
      .send({ reason: 'owner removed photo' });
    const staleAfterDelete = await request(context.app)
      .patch(`/api/v1/listings/${draft.id}/media/order`)
      .set('Authorization', auth)
      .send({
        version: currentList.body.data.orderVersion,
        orderedMediaIds: [first.body.data.media.id, second.body.data.media.id],
      });

    expect(staleAfterCreate.status).toBe(409);
    expect(staleAfterCreate.body.error.code).toBe('VERSION_CONFLICT');
    expect(staleAfterDelete.status).toBe(409);
    expect(staleAfterDelete.body.error.code).toBe('VERSION_CONFLICT');
  });

  it('replays stored delete idempotency results without repeating provider deletion', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('705');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const completed = await completeNewPhoto(context, auth, draft.id);

    const firstDelete = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${completed.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-replay-705')
      .send({ reason: 'owner removed photo' });
    const replay = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${completed.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-replay-705')
      .send({ reason: 'owner removed photo' });

    expect(firstDelete.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(replay.body.data).toEqual(firstDelete.body.data);
    expect(context.provider.deletedPublicIds).toHaveLength(1);
  });

  it('rejects idempotency key reuse for a different delete request', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('706');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const first = await completeNewPhoto(context, auth, draft.id);
    const second = await completeNewPhoto(context, auth, draft.id);

    const deleted = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${first.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-conflict-706')
      .send({ reason: 'owner removed photo' });
    const conflict = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${second.body.data.media.id}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-conflict-706')
      .send({ reason: 'owner removed photo' });

    expect(deleted.status).toBe(200);
    expect(conflict.status).toBe(409);
    expect(conflict.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });

  it('does not let late delete-failure handling resurrect a deleted asset', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('707');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const completed = await completeNewPhoto(context, auth, draft.id);
    const mediaId = completed.body.data.media.id;
    const createdAsset = await readMediaAsset(mediaId);
    expect(createdAsset).not.toBeNull();

    const deleted = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-no-resurrect-707')
      .send(deleteRequestBody);
    const lateFailureUpdate = await context.mediaRepository.markDeleteFailed(
      mediaId,
      createdAsset!.ownerId,
      'late idempotency storage failure',
    );
    const asset = await readMediaAsset(mediaId);
    const state = await readMediaState(draft.id, createdAsset!.ownerId);

    expect(deleted.status).toBe(200);
    expect(lateFailureUpdate).toBeNull();
    expect(asset?.status).toBe('deleted');
    expect(state).toMatchObject({ activeCount: 0, orderVersion: 3 });
  });

  it('keeps active count and order version consistent after finalization failure and retry', async () => {
    let failFinalization = true;
    const repository = new MongooseMediaRepository({
      failDeleteFinalizationBeforeIdempotency: () => failFinalization,
    });
    const context = createMongoMediaTestApp(repository);
    const auth = token('708');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const completed = await completeNewPhoto(context, auth, draft.id);
    const mediaId = completed.body.data.media.id;
    const createdAsset = await readMediaAsset(mediaId);
    expect(createdAsset).not.toBeNull();

    const failed = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-finalize-retry-708')
      .send(deleteRequestBody);
    const afterFailureAsset = await readMediaAsset(mediaId);
    const afterFailureState = await readMediaState(draft.id, createdAsset!.ownerId);
    failFinalization = false;
    const retried = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-finalize-retry-708')
      .send(deleteRequestBody);
    const afterRetryAsset = await readMediaAsset(mediaId);
    const afterRetryState = await readMediaState(draft.id, createdAsset!.ownerId);

    expect(failed.status).toBe(503);
    expect(afterFailureAsset?.status).toBe('delete_pending');
    expect(afterFailureState).toMatchObject({ activeCount: 1, orderVersion: 2 });
    expect(retried.status).toBe(200);
    expect(afterRetryAsset?.status).toBe('deleted');
    expect(afterRetryState).toMatchObject({ activeCount: 0, orderVersion: 3 });
  });

  it('retries the same key after a transient provider delete failure', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('709');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const completed = await completeNewPhoto(context, auth, draft.id);
    const mediaId = completed.body.data.media.id;
    context.provider.failDeletes = true;

    const failed = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-provider-retry-709')
      .send(deleteRequestBody);
    context.provider.failDeletes = false;
    const retried = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-provider-retry-709')
      .send(deleteRequestBody);
    const replay = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-provider-retry-709')
      .send(deleteRequestBody);

    expect(failed.status).toBe(503);
    expect(retried.status).toBe(200);
    expect(replay.status).toBe(200);
    expect(context.provider.deletedPublicIds).toHaveLength(1);
  });

  it('reclaims an abandoned in-progress idempotency lease after expiry', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('710');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const completed = await completeNewPhoto(context, auth, draft.id);
    const mediaId = completed.body.data.media.id;
    const createdAsset = await readMediaAsset(mediaId);
    expect(createdAsset).not.toBeNull();
    const expired = new Date(Date.now() - 60_000);
    await context.mediaRepository.beginDeleteIdempotency({
      key: 'delete-expired-lease-710',
      ownerId: createdAsset!.ownerId,
      listingId: draft.id,
      mediaId,
      requestFingerprint: deleteFingerprintForTest({
        ownerId: createdAsset!.ownerId,
        listingId: draft.id,
        mediaId,
      }),
      now: expired,
      leaseExpiresAt: expired,
    });

    const reclaimed = await request(context.app)
      .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
      .set('Authorization', auth)
      .set('Idempotency-Key', 'delete-expired-lease-710')
      .send(deleteRequestBody);

    expect(reclaimed.status).toBe(200);
    expect(context.provider.deletedPublicIds).toHaveLength(1);
  });

  it('prevents concurrent same-key deletes from applying two state transitions', async () => {
    const context = createMongoMediaTestApp();
    const auth = token('711');
    await activateOwner(context.app, auth);
    const draft = await createDraft(context.app, auth);
    const completed = await completeNewPhoto(context, auth, draft.id);
    const mediaId = completed.body.data.media.id;
    const createdAsset = await readMediaAsset(mediaId);
    expect(createdAsset).not.toBeNull();

    const [first, second] = await Promise.all([
      request(context.app)
        .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'delete-concurrent-711')
        .send(deleteRequestBody),
      request(context.app)
        .delete(`/api/v1/listings/${draft.id}/media/${mediaId}`)
        .set('Authorization', auth)
        .set('Idempotency-Key', 'delete-concurrent-711')
        .send(deleteRequestBody),
    ]);
    const state = await readMediaState(draft.id, createdAsset!.ownerId);

    expect([first.status, second.status].filter((status) => status === 200).length).toBeGreaterThan(
      0,
    );
    expect([first.status, second.status].every((status) => status === 200 || status === 409)).toBe(
      true,
    );
    expect(state).toMatchObject({ activeCount: 0, orderVersion: 3 });
    expect(context.provider.deletedPublicIds).toHaveLength(1);
  });
});
