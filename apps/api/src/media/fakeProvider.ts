import type {
  CompleteListingPhotoUploadRequest,
  ListingPhotoFormat,
  ListingPhotoMimeType,
  MediaProvider,
  SignedListingPhotoUploadResponse,
} from '@rental/contracts';

type FakeResource = {
  providerAssetId: string;
  publicId: string;
  format: ListingPhotoFormat;
  mimeType: ListingPhotoMimeType;
  bytes: number;
  width: number;
  height: number;
  version: number;
};

export class FakeMediaProvider implements MediaProvider {
  readonly provider = 'memory' as const;
  readonly deletedPublicIds: string[] = [];
  failDeletes = false;
  private readonly resources = new Map<string, FakeResource>();

  constructor(
    private readonly options: {
      cloudName?: string;
      ttlSeconds?: number;
      maxBytes?: number;
    } = {},
  ) {}

  async createSignedPhotoUpload(input: {
    publicId: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<SignedListingPhotoUploadResponse> {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = this.sign(input.publicId, timestamp);
    return {
      uploadUrl: `https://api.cloudinary.test/v1_1/${this.options.cloudName ?? 'test'}/image/upload`,
      provider: this.provider,
      publicId: input.publicId,
      resourceType: 'image',
      expiresAt: new Date((timestamp + (this.options.ttlSeconds ?? 300)) * 1000).toISOString(),
      maxBytes: this.options.maxBytes ?? 8_000_000,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
      params: {
        apiKey: 'fake-api-key',
        timestamp,
        signature,
        publicId: input.publicId,
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
  }

  verifyUploadResponse(input: CompleteListingPhotoUploadRequest) {
    return input.signature === this.responseSignature(input.publicId, input.version);
  }

  verifySignedUploadParams(input: { publicId: string; timestamp: number; signature: string }) {
    return input.signature === this.sign(input.publicId, input.timestamp);
  }

  async inspectPhoto(publicId: string) {
    const resource = this.resources.get(publicId);
    if (!resource) throw new Error('Fake media resource not found');
    return { provider: this.provider, resourceType: 'image' as const, ...resource };
  }

  async deletePhoto(publicId: string) {
    if (this.failDeletes) throw new Error('Fake provider delete failed');
    this.deletedPublicIds.push(publicId);
  }

  buildDeliveryUrls(publicId: string) {
    const encoded = publicId
      .split('/')
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    return {
      thumbnail: `https://res.cloudinary.test/image/upload/c_fill,w_320,h_240,q_auto/f_auto/${encoded}`,
      display: `https://res.cloudinary.test/image/upload/c_limit,w_1600,q_auto/f_auto/${encoded}`,
    };
  }

  seedResource(input: Omit<FakeResource, 'providerAssetId'> & { providerAssetId?: string }) {
    this.resources.set(input.publicId, {
      providerAssetId: input.providerAssetId ?? `fake-${input.publicId}`,
      ...input,
    });
  }

  signedUploadSignature(publicId: string, timestamp: number) {
    return this.sign(publicId, timestamp);
  }

  uploadResponseSignature(publicId: string, version: number) {
    return this.responseSignature(publicId, version);
  }

  private sign(publicId: string, timestamp: number) {
    return `sig_${Buffer.from(`${publicId}:${timestamp}`).toString('base64url')}`;
  }

  private responseSignature(publicId: string, version: number) {
    return `res_${Buffer.from(`${publicId}:${version}`).toString('base64url')}`;
  }
}
