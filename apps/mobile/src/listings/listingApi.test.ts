import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignedListingPhotoUploadResponse } from '@rental/contracts';
import type { LocalPhotoAsset } from './listingApi';

const jsonResponse = (body: unknown, status = 200) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

describe('Phase 3D mobile listing API client', () => {
  beforeEach(() => {
    vi.resetModules();
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://api.test/api/v1';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a draft and retains the authoritative ID/version', async () => {
    const fetchMock = vi.fn(() =>
      jsonResponse({
        ok: true,
        data: {
          listing: {
            id: 'listing-1',
            ownerId: 'owner-1',
            category: 'flat',
            publisherRole: 'property_owner',
            status: 'draft',
            draft: {},
            missingRequiredFields: [],
            version: 1,
            createdAt: '2026-09-21T00:00:00.000Z',
            updatedAt: '2026-09-21T00:00:00.000Z',
          },
        },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { createListingDraft } = await import('./listingApi');

    const listing = await createListingDraft('token', { category: 'flat' }, 'draft-key-1');

    expect(listing.id).toBe('listing-1');
    expect(listing.version).toBe(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.test/api/v1/listings',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer token',
          'Idempotency-Key': 'draft-key-1',
        }),
      }),
    );
  });

  it('uploads through signed upload, completion, and authoritative media refresh', async () => {
    const signedUpload: SignedListingPhotoUploadResponse = {
      uploadUrl: 'https://cloudinary.test/upload',
      provider: 'cloudinary',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      expiresAt: '2026-09-21T00:05:00.000Z',
      maxBytes: 20_000_000,
      allowedMimeTypes: ['image/jpeg'],
      params: {
        apiKey: 'public-key',
        timestamp: 1770000000,
        signature: 's'.repeat(40),
        publicId: 'folder/listing-1/photo',
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, data: { upload: signedUpload } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, data: { media: { id: 'media-1' } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ok: true,
            data: {
              results: [{ id: 'media-1', guidedLabel: 'room', sortOrder: 0 }],
              orderVersion: 2,
            },
          }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const { uploadListingPhoto } = await import('./listingApi');
    const asset: LocalPhotoAsset = {
      uri: 'file:///photo.jpg',
      fileName: 'room.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1000,
      width: 1200,
      height: 800,
    };

    const media = await uploadListingPhoto('token', 'listing-1', asset, 'room', async () => ({
      publicId: signedUpload.publicId,
      version: 123,
      signature: 'c'.repeat(40),
      resourceType: 'image',
      format: 'jpg',
      mimeType: 'image/jpeg',
      bytes: 1000,
      width: 1200,
      height: 800,
      originalFilename: 'room.jpg',
    }));

    expect(media.orderVersion).toBe(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.test/api/v1/listings/listing-1/media/complete',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"signedUploadSignature"'),
      }),
    );
  });

  it('fails local photo validation before contacting providers and allows retry with valid input', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { uploadListingPhoto, validateLocalPhotoAsset } = await import('./listingApi');
    const badAsset: LocalPhotoAsset = {
      uri: 'file:///doc.pdf',
      fileName: 'doc.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      width: 100,
      height: 100,
    };

    expect(validateLocalPhotoAsset(badAsset)).toContain('JPG');
    await expect(uploadListingPhoto('token', 'listing-1', badAsset, 'room')).rejects.toThrow('JPG');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('respects signed upload MIME and size policy before provider upload', async () => {
    const signedUpload: SignedListingPhotoUploadResponse = {
      uploadUrl: 'https://cloudinary.test/upload',
      provider: 'cloudinary',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      expiresAt: '2026-09-21T00:05:00.000Z',
      maxBytes: 500,
      allowedMimeTypes: ['image/png'],
      params: {
        apiKey: 'public-key',
        timestamp: 1770000000,
        signature: 's'.repeat(40),
        publicId: 'folder/listing-1/photo',
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ ok: true, data: { upload: signedUpload } }),
        }),
      ),
    );
    const { uploadListingPhoto } = await import('./listingApi');
    const directUpload = vi.fn();

    await expect(
      uploadListingPhoto(
        'token',
        'listing-1',
        {
          uri: 'file:///room.jpg',
          fileName: 'room.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1000,
        },
        'room',
        directUpload,
      ),
    ).rejects.toThrow(/under|not allowed/);
    expect(directUpload).not.toHaveBeenCalled();
  });

  it('resolves optional picker metadata before signing instead of rejecting immediately', async () => {
    const signedUpload: SignedListingPhotoUploadResponse = {
      uploadUrl: 'https://cloudinary.test/upload',
      provider: 'cloudinary',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      expiresAt: '2026-09-21T00:05:00.000Z',
      maxBytes: 20_000_000,
      allowedMimeTypes: ['image/jpeg'],
      params: {
        apiKey: 'public-key',
        timestamp: 1770000000,
        signature: 's'.repeat(40),
        publicId: 'folder/listing-1/photo',
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, data: { upload: signedUpload } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, data: { media: { id: 'media-1' } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ok: true,
            data: { results: [{ id: 'media-1', guidedLabel: 'room' }], orderVersion: 3 },
          }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const { uploadListingPhoto } = await import('./listingApi');
    const directUpload = vi.fn(async () => ({
      publicId: signedUpload.publicId,
      version: 123,
      signature: 'c'.repeat(40),
      resourceType: 'image' as const,
      format: 'jpg' as const,
      mimeType: 'image/jpeg' as const,
      bytes: 1200,
      width: 1200,
      height: 800,
      originalFilename: 'room.jpg',
    }));

    const media = await uploadListingPhoto(
      'token',
      'listing-1',
      { uri: 'file:///room.jpg', fileName: 'room.jpg' },
      'room',
      directUpload,
      async () => ({ mimeType: 'image/jpeg', sizeBytes: 1200 }),
    );

    expect(media.orderVersion).toBe(3);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.test/api/v1/listings/listing-1/media/sign',
      expect.objectContaining({ body: expect.stringContaining('"sizeBytes":1200') }),
    );
  });

  it('uploads to a physical-device-safe local target with file metadata for finalization', async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://dev-api.lan:3000/api/v1';
    const signedUpload: SignedListingPhotoUploadResponse = {
      uploadUrl: 'http://dev-api.lan:3000/api/v1/media/local-upload',
      provider: 'memory',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      expiresAt: '2026-09-21T00:05:00.000Z',
      maxBytes: 20_000_000,
      allowedMimeTypes: ['image/jpeg'],
      params: {
        apiKey: 'local-development',
        timestamp: 1770000000,
        signature: 's'.repeat(40),
        publicId: 'folder/listing-1/photo',
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, data: { upload: signedUpload } }),
      })
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        const form = init.body as FormData;
        expect(form.get('width')).toBe('1200');
        expect(form.get('height')).toBe('800');
        expect(form.get('public_id')).toBe(signedUpload.publicId);
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              public_id: signedUpload.publicId,
              version: 123,
              signature: 'c'.repeat(40),
              resource_type: 'image',
              format: 'jpg',
              bytes: 1200,
              width: 1200,
              height: 800,
              original_filename: 'room.jpg',
            }),
        });
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ ok: true, data: { media: { id: 'media-1' } } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ok: true,
            data: { results: [{ id: 'media-1', guidedLabel: 'room' }], orderVersion: 4 },
          }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const { uploadListingPhoto } = await import('./listingApi');

    const media = await uploadListingPhoto(
      'token',
      'listing-1',
      {
        uri: 'file:///room.jpg',
        fileName: 'room.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 1200,
        width: 1200,
        height: 800,
      },
      'room',
    );

    expect(media.orderVersion).toBe(4);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      signedUpload.uploadUrl,
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('rejects localhost or placeholder upload targets before provider upload', async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://dev-api.lan:3000/api/v1';
    const signedUpload: SignedListingPhotoUploadResponse = {
      uploadUrl: 'http://localhost:3000/api/v1/media/local-upload',
      provider: 'memory',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      expiresAt: '2026-09-21T00:05:00.000Z',
      maxBytes: 20_000_000,
      allowedMimeTypes: ['image/jpeg'],
      params: {
        apiKey: 'local-development',
        timestamp: 1770000000,
        signature: 's'.repeat(40),
        publicId: 'folder/listing-1/photo',
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ ok: true, data: { upload: signedUpload } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const { uploadListingPhoto } = await import('./listingApi');

    await expect(
      uploadListingPhoto(
        'token',
        'listing-1',
        {
          uri: 'file:///room.jpg',
          fileName: 'room.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1200,
        },
        'room',
      ),
    ).rejects.toThrow('not reachable');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('surfaces provider network failures with a useful upload error', async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://dev-api.lan:3000/api/v1';
    const signedUpload: SignedListingPhotoUploadResponse = {
      uploadUrl: 'http://dev-api.lan:3000/api/v1/media/local-upload',
      provider: 'memory',
      publicId: 'folder/listing-1/photo',
      resourceType: 'image',
      expiresAt: '2026-09-21T00:05:00.000Z',
      maxBytes: 20_000_000,
      allowedMimeTypes: ['image/jpeg'],
      params: {
        apiKey: 'local-development',
        timestamp: 1770000000,
        signature: 's'.repeat(40),
        publicId: 'folder/listing-1/photo',
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: () => Promise.resolve({ ok: true, data: { upload: signedUpload } }),
        })
        .mockRejectedValueOnce(new TypeError('Network request failed')),
    );
    const { uploadListingPhoto } = await import('./listingApi');

    await expect(
      uploadListingPhoto(
        'token',
        'listing-1',
        {
          uri: 'file:///room.jpg',
          fileName: 'room.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 1200,
        },
        'room',
      ),
    ).rejects.toThrow('could not reach');
  });

  it('surfaces media reorder version conflicts without hiding the error code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        jsonResponse(
          {
            ok: false,
            error: {
              code: 'VERSION_CONFLICT',
              message: 'Stale media order',
              correlationId: '11111111-1111-4111-8111-111111111111',
            },
          },
          409,
        ),
      ),
    );
    const { reorderListingMedia } = await import('./listingApi');
    const { ApiRequestError } = await import('../auth/api');

    await expect(
      reorderListingMedia('token', 'listing-1', { version: 1, orderedMediaIds: ['b', 'a'] }),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    await expect(
      reorderListingMedia('token', 'listing-1', { version: 1, orderedMediaIds: ['b', 'a'] }),
    ).rejects.toBeInstanceOf(ApiRequestError);
  });

  it('calls Phase 5 owner operation and inventory endpoints with versioned payloads', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ok: true,
            data: {
              listing: {
                id: 'listing-1',
                ownerId: 'owner-1',
                category: 'pg_hostel_bed',
                publisherRole: 'pg_manager',
                status: 'paused',
                draft: {},
                missingRequiredFields: [],
                version: 3,
                createdAt: '2026-09-21T00:00:00.000Z',
                updatedAt: '2026-09-21T00:00:00.000Z',
              },
            },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            ok: true,
            data: {
              unit: { id: 'unit-1', listingId: 'listing-1', status: 'available', version: 1 },
            },
          }),
      });
    vi.stubGlobal('fetch', fetchMock);
    const { applyOwnerListingOperation, createInventoryUnit } = await import('./listingApi');

    await applyOwnerListingOperation('token', 'listing-1', 'pause', { expectedVersion: 2 });
    await createInventoryUnit('token', 'listing-1', {
      expectedListingVersion: 3,
      status: 'available',
      availableBeds: 2,
    });

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://api.test/api/v1/listings/listing-1/pause',
      expect.objectContaining({
        method: 'POST',
        body: '{"expectedVersion":2}',
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://api.test/api/v1/listings/listing-1/units',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"expectedListingVersion":3'),
      }),
    );
  });
});
