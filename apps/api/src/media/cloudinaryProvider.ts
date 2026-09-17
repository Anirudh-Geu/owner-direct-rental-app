import { v2 as cloudinary } from 'cloudinary';
import type {
  CompleteListingPhotoUploadRequest,
  ListingPhotoFormat,
  ListingPhotoMimeType,
  MediaProvider,
  SignedListingPhotoUploadResponse,
} from '@rental/contracts';
import type { Environment } from '@rental/config';

type CloudinaryResource = {
  asset_id?: string;
  public_id?: string;
  resource_type?: string;
  format?: string;
  bytes?: number;
  width?: number;
  height?: number;
  version?: number;
};

const formatToMimeType: Record<ListingPhotoFormat, ListingPhotoMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

export class CloudinaryMediaProvider implements MediaProvider {
  readonly provider = 'cloudinary' as const;

  constructor(private readonly env: Environment) {
    if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
      throw new Error('Cloudinary media provider requires cloud name, API key, and API secret');
    }
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
  }

  async createSignedPhotoUpload(input: {
    publicId: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<SignedListingPhotoUploadResponse> {
    const timestamp = Math.floor(Date.now() / 1000);
    const signedParams = signedUploadParams(input.publicId, timestamp);
    const signature = cloudinary.utils.api_sign_request(
      signedParams,
      this.env.CLOUDINARY_API_SECRET!,
    );

    return {
      uploadUrl: `https://api.cloudinary.com/v1_1/${this.env.CLOUDINARY_CLOUD_NAME}/image/upload`,
      provider: this.provider,
      publicId: input.publicId,
      resourceType: 'image',
      expiresAt: new Date(
        (timestamp + this.env.CLOUDINARY_SIGNATURE_TTL_SECONDS) * 1000,
      ).toISOString(),
      maxBytes: this.env.MEDIA_MAX_BYTES,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
      params: {
        apiKey: this.env.CLOUDINARY_API_KEY!,
        timestamp,
        signature,
        publicId: input.publicId,
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
  }

  verifySignedUploadParams(input: { publicId: string; timestamp: number; signature: string }) {
    const expected = cloudinary.utils.api_sign_request(
      signedUploadParams(input.publicId, input.timestamp),
      this.env.CLOUDINARY_API_SECRET!,
    );
    return expected === input.signature;
  }

  verifyUploadResponse(input: CompleteListingPhotoUploadRequest) {
    const expected = cloudinary.utils.api_sign_request(
      { public_id: input.publicId, version: input.version },
      this.env.CLOUDINARY_API_SECRET!,
    );
    return expected === input.signature;
  }

  async inspectPhoto(publicId: string) {
    const resource = (await cloudinary.api.resource(publicId, {
      resource_type: 'image',
      type: 'upload',
    })) as CloudinaryResource;
    const format = normalizeFormat(resource.format);
    if (!resource.asset_id || !resource.public_id || resource.resource_type !== 'image') {
      throw new Error('Cloudinary resource inspection returned incomplete image metadata');
    }
    if (
      !format ||
      typeof resource.bytes !== 'number' ||
      typeof resource.width !== 'number' ||
      typeof resource.height !== 'number' ||
      typeof resource.version !== 'number'
    ) {
      throw new Error('Cloudinary resource inspection returned unsupported image metadata');
    }
    return {
      provider: this.provider,
      providerAssetId: resource.asset_id,
      publicId: resource.public_id,
      resourceType: 'image' as const,
      format,
      mimeType: formatToMimeType[format],
      bytes: resource.bytes,
      width: resource.width,
      height: resource.height,
      version: resource.version,
    };
  }

  async deletePhoto(publicId: string) {
    await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      type: 'upload',
      invalidate: true,
    });
  }

  buildDeliveryUrls(publicId: string) {
    return {
      thumbnail: cloudinary.url(publicId, {
        secure: true,
        resource_type: 'image',
        transformation: [
          { crop: 'fill', width: 320, height: 240, quality: 'auto' },
          { fetch_format: 'auto' },
        ],
      }),
      display: cloudinary.url(publicId, {
        secure: true,
        resource_type: 'image',
        transformation: [{ crop: 'limit', width: 1600, quality: 'auto' }, { fetch_format: 'auto' }],
      }),
    };
  }
}

const signedUploadParams = (publicId: string, timestamp: number) => ({
  public_id: publicId,
  timestamp,
  overwrite: false,
  unique_filename: false,
  use_filename: false,
});

const normalizeFormat = (format: string | undefined): ListingPhotoFormat | null => {
  if (!format) return null;
  const normalized = format.toLowerCase();
  if (normalized === 'jpg' || normalized === 'jpeg') return normalized;
  if (normalized === 'png' || normalized === 'webp' || normalized === 'avif') return normalized;
  return null;
};
