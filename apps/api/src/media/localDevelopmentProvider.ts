import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import type {
  CompleteListingPhotoUploadRequest,
  ListingPhotoFormat,
  ListingPhotoMimeType,
  MediaProvider,
  SignedListingPhotoUploadResponse,
} from '@rental/contracts';
import { approvedListingPhotoMimeTypes } from '@rental/contracts';
import type { Environment } from '@rental/config';
import { AppError } from '../errors.js';

type LocalResource = {
  providerAssetId: string;
  publicId: string;
  resourceType: 'image';
  format: ListingPhotoFormat;
  mimeType: ListingPhotoMimeType;
  bytes: number;
  width: number;
  height: number;
  version: number;
  fileName: string;
  deliveryBaseUrl: string;
};

type MultipartPart = {
  name: string;
  filename?: string;
  contentType?: string;
  body: Buffer;
};

const formatToMimeType: Record<ListingPhotoFormat, ListingPhotoMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
};

export class LocalDevelopmentMediaProvider implements MediaProvider {
  readonly provider = 'memory' as const;
  private readonly resources = new Map<string, LocalResource>();
  private readonly signingSecret = randomBytes(32).toString('hex');
  private readonly storageRoot: string;

  constructor(private readonly env: Environment) {
    this.storageRoot = resolve(env.MEDIA_LOCAL_STORAGE_DIR);
  }

  async createSignedPhotoUpload(input: {
    publicId: string;
    mimeType: string;
    sizeBytes: number;
    uploadBaseUrl?: string;
  }): Promise<SignedListingPhotoUploadResponse> {
    if (!input.uploadBaseUrl) {
      throw new AppError(
        503,
        'MEDIA_CONFIGURATION_ERROR',
        'Local media uploads require a public API base URL',
      );
    }
    const timestamp = Math.floor(Date.now() / 1000);
    return {
      uploadUrl: `${input.uploadBaseUrl.replace(/\/+$/g, '')}/media/local-upload`,
      provider: this.provider,
      publicId: input.publicId,
      resourceType: 'image',
      expiresAt: new Date((timestamp + this.env.CLOUDINARY_SIGNATURE_TTL_SECONDS) * 1000).toISOString(),
      maxBytes: this.env.MEDIA_MAX_BYTES,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif'],
      params: {
        apiKey: 'local-development',
        timestamp,
        signature: this.signUpload(input.publicId, timestamp),
        publicId: input.publicId,
        overwrite: false,
        uniqueFilename: false,
        useFilename: false,
      },
    };
  }

  async acceptSignedUpload(input: {
    contentType: string | undefined;
    body: Buffer;
    uploadBaseUrl: string;
  }) {
    const parts = parseMultipart(input.contentType, input.body);
    const fields = new Map<string, string>();
    let file: MultipartPart | undefined;
    for (const part of parts) {
      if (part.name === 'file') {
        file = part;
      } else {
        fields.set(part.name, part.body.toString('utf8'));
      }
    }
    if (!file) throw new AppError(400, 'UPLOAD_REJECTED', 'Photo file is required');
    const publicId = requireField(fields, 'public_id');
    const timestamp = Number(requireField(fields, 'timestamp'));
    const signature = requireField(fields, 'signature');
    if (!Number.isInteger(timestamp) || !this.verifySignedUploadParams({ publicId, timestamp, signature })) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Signed upload parameters are invalid');
    }
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (timestamp > nowSeconds || nowSeconds - timestamp > this.env.CLOUDINARY_SIGNATURE_TTL_SECONDS) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Signed upload has expired');
    }
    if (fields.get('overwrite') !== 'false' || fields.get('unique_filename') !== 'false' || fields.get('use_filename') !== 'false') {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Signed upload parameters are invalid');
    }

    const mimeType = normalizeMimeType(file.contentType);
    if (!mimeType || !approvedListingPhotoMimeTypes.includes(mimeType)) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Only approved raster listing photos are allowed');
    }
    if (file.body.length <= 0 || file.body.length > this.env.MEDIA_MAX_BYTES) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Photo size is outside the allowed limit');
    }
    const format = normalizeFormat(extname(file.filename ?? ''));
    if (!format || formatToMimeType[format] !== mimeType) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Uploaded photo format is unsupported');
    }
    const dimensions = readImageDimensions(file.body, mimeType) ?? readSubmittedDimensions(fields);
    if (!dimensions) {
      throw new AppError(400, 'UPLOAD_REJECTED', 'Uploaded photo dimensions are invalid');
    }

    const assetToken = assetTokenForPublicId(publicId);
    const fileName = `${assetToken}.${format === 'jpeg' ? 'jpg' : format}`;
    await mkdir(this.storageRoot, { recursive: true });
    await writeFile(join(this.storageRoot, fileName), file.body);
    const version = Math.floor(Date.now() / 1000);
    const resource: LocalResource = {
      providerAssetId: `local-${assetToken}`,
      publicId,
      resourceType: 'image',
      format,
      mimeType,
      bytes: file.body.length,
      width: dimensions.width,
      height: dimensions.height,
      version,
      fileName,
      deliveryBaseUrl: input.uploadBaseUrl.replace(/\/+$/g, ''),
    };
    this.resources.set(publicId, resource);
    await writeFile(join(this.storageRoot, `${assetToken}.json`), JSON.stringify(resource));

    return {
      public_id: publicId,
      version,
      signature: this.responseSignature(publicId, version),
      resource_type: 'image',
      format,
      bytes: resource.bytes,
      width: resource.width,
      height: resource.height,
      original_filename: file.filename,
    };
  }

  verifySignedUploadParams(input: { publicId: string; timestamp: number; signature: string }) {
    return this.signUpload(input.publicId, input.timestamp) === input.signature;
  }

  verifyUploadResponse(input: CompleteListingPhotoUploadRequest) {
    return input.signature === this.responseSignature(input.publicId, input.version);
  }

  async inspectPhoto(publicId: string) {
    const resource = await this.readResource(publicId);
    return {
      provider: this.provider,
      providerAssetId: resource.providerAssetId,
      publicId: resource.publicId,
      resourceType: 'image' as const,
      format: resource.format,
      mimeType: resource.mimeType,
      bytes: resource.bytes,
      width: resource.width,
      height: resource.height,
      version: resource.version,
    };
  }

  async deletePhoto(publicId: string) {
    this.resources.delete(publicId);
  }

  buildDeliveryUrls(publicId: string) {
    const resource = this.resources.get(publicId);
    const baseUrl = resource?.deliveryBaseUrl ?? '';
    const token = assetTokenForPublicId(publicId);
    const url = baseUrl ? `${baseUrl}/media/local-assets/${token}` : '';
    return { thumbnail: url, display: url };
  }

  async readAsset(assetToken: string) {
    const metadata = await this.readResourceByToken(assetToken);
    const bytes = await readFile(join(this.storageRoot, metadata.fileName));
    return { bytes, mimeType: metadata.mimeType };
  }

  private async readResource(publicId: string) {
    const existing = this.resources.get(publicId);
    if (existing) return existing;
    return this.readResourceByToken(assetTokenForPublicId(publicId));
  }

  private async readResourceByToken(assetToken: string) {
    try {
      const raw = await readFile(join(this.storageRoot, `${assetToken}.json`), 'utf8');
      const parsed = JSON.parse(raw) as LocalResource;
      this.resources.set(parsed.publicId, parsed);
      return parsed;
    } catch {
      throw new AppError(404, 'NOT_FOUND', 'Local media asset was not found');
    }
  }

  private signUpload(publicId: string, timestamp: number) {
    return createHmac('sha256', this.signingSecret)
      .update(stableJson({ overwrite: false, public_id: publicId, timestamp, unique_filename: false, use_filename: false }))
      .digest('hex');
  }

  private responseSignature(publicId: string, version: number) {
    return createHmac('sha256', this.signingSecret)
      .update(stableJson({ public_id: publicId, version }))
      .digest('hex');
  }
}

export const isLocalDevelopmentMediaProvider = (
  provider: MediaProvider,
): provider is LocalDevelopmentMediaProvider => provider instanceof LocalDevelopmentMediaProvider;

const requireField = (fields: Map<string, string>, name: string) => {
  const value = fields.get(name);
  if (!value) throw new AppError(400, 'UPLOAD_REJECTED', 'Signed upload parameters are invalid');
  return value;
};

const normalizeMimeType = (value: string | undefined): ListingPhotoMimeType | null => {
  if (!value) return null;
  const normalized = value.toLowerCase().split(';')[0]?.trim();
  return approvedListingPhotoMimeTypes.includes(normalized as ListingPhotoMimeType)
    ? (normalized as ListingPhotoMimeType)
    : null;
};

const normalizeFormat = (extension: string): ListingPhotoFormat | null => {
  const normalized = extension.replace(/^\./, '').toLowerCase();
  if (normalized === 'jpg' || normalized === 'jpeg') return normalized;
  if (normalized === 'png' || normalized === 'webp' || normalized === 'avif') return normalized;
  return null;
};

const readSubmittedDimensions = (fields: Map<string, string>) => {
  const width = Number(fields.get('width'));
  const height = Number(fields.get('height'));
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0
    ? { width, height }
    : null;
};

const readImageDimensions = (body: Buffer, mimeType: ListingPhotoMimeType) => {
  if (mimeType === 'image/png' && body.length >= 24 && body.toString('ascii', 1, 4) === 'PNG') {
    return { width: body.readUInt32BE(16), height: body.readUInt32BE(20) };
  }
  if (mimeType === 'image/jpeg') return readJpegDimensions(body);
  return null;
};

const readJpegDimensions = (body: Buffer) => {
  let offset = 2;
  while (offset + 9 < body.length) {
    if (body[offset] !== 0xff) return null;
    const marker = body[offset + 1];
    if (marker === undefined) return null;
    const length = body.readUInt16BE(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: body.readUInt16BE(offset + 5), width: body.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
};

const parseMultipart = (contentType: string | undefined, body: Buffer) => {
  const boundary = /boundary=([^;]+)/i.exec(contentType ?? '')?.[1]?.replace(/^"|"$/g, '');
  if (!boundary) throw new AppError(400, 'UPLOAD_REJECTED', 'Upload body is invalid');
  const delimiter = Buffer.from(`--${boundary}`);
  const parts: MultipartPart[] = [];
  let cursor = body.indexOf(delimiter);
  while (cursor !== -1) {
    cursor += delimiter.length;
    if (body.subarray(cursor, cursor + 2).toString() === '--') break;
    if (body.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const next = body.indexOf(delimiter, cursor);
    if (next === -1) break;
    const rawPart = body.subarray(cursor, next - 2);
    const headerEnd = rawPart.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd !== -1) {
      const headers = rawPart.subarray(0, headerEnd).toString('utf8');
      const partBody = rawPart.subarray(headerEnd + 4);
      const disposition = /content-disposition:\s*form-data;([^\r\n]+)/i.exec(headers)?.[1] ?? '';
      const name = /name="([^"]+)"/i.exec(disposition)?.[1];
      if (name) {
        const filename = /filename="([^"]*)"/i.exec(disposition)?.[1];
        const contentType = /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1]?.trim();
        parts.push({
          name,
          ...(filename ? { filename } : {}),
          ...(contentType ? { contentType } : {}),
          body: partBody,
        });
      }
    }
    cursor = next;
  }
  return parts;
};

const assetTokenForPublicId = (publicId: string) =>
  createHash('sha256').update(publicId).digest('base64url');

const stableJson = (value: Record<string, unknown>) =>
  `{${Object.entries(value)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => `${JSON.stringify(key)}:${JSON.stringify(item)}`)
    .join(',')}}`;
