import {
  approvedListingPhotoMimeTypes,
  type CompleteListingPhotoUploadRequest,
  type GuidedPhotoLabel,
  type ListingCategory,
  type ListingDraftCreateRequest,
  type ListingDraftUpdateRequest,
  type ListingMediaListResponse,
  type ListingPhotoFormat,
  type ListingPhotoMimeType,
  type ListingRequirementsResponse,
  type ListingSubmissionResult,
  type OwnerListingDto,
  type OwnerMediaDto,
  type PublisherDeclarationAcceptanceRequest,
  type SignedListingPhotoUploadRequest,
  type SignedListingPhotoUploadResponse,
} from '@rental/contracts';
import { apiFetch } from '../auth/api';

export interface LocalPhotoAsset {
  uri: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
}

export interface UploadedProviderAsset {
  publicId: string;
  version: number;
  signature: string;
  resourceType: 'image';
  format: ListingPhotoFormat;
  mimeType: ListingPhotoMimeType;
  bytes: number;
  width: number;
  height: number;
  originalFilename?: string;
}

export const createListingDraft = (
  token: string,
  input: ListingDraftCreateRequest,
  idempotencyKey: string,
) =>
  apiFetch<{ listing: OwnerListingDto }>('/listings', {
    method: 'POST',
    token,
    idempotencyKey,
    body: JSON.stringify(input),
  }).then((data) => data.listing);

export const listMyListings = (token: string) =>
  apiFetch<{ results: OwnerListingDto[] }>('/listings/mine', {
    method: 'GET',
    token,
  }).then((data) => data.results);

export const getListingDraft = (token: string, listingId: string) =>
  apiFetch<{ listing: OwnerListingDto }>(`/listings/${encodeURIComponent(listingId)}`, {
    method: 'GET',
    token,
  }).then((data) => data.listing);

export const updateListingDraft = (
  token: string,
  listingId: string,
  input: ListingDraftUpdateRequest,
) =>
  apiFetch<{ listing: OwnerListingDto }>(`/listings/${encodeURIComponent(listingId)}`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.listing);

export const getListingRequirements = (token: string, category: ListingCategory) =>
  apiFetch<ListingRequirementsResponse>(`/listing-requirements/${category}`, {
    method: 'GET',
    token,
  });

export const requestSignedPhotoUpload = (
  token: string,
  listingId: string,
  input: SignedListingPhotoUploadRequest,
) =>
  apiFetch<{ upload: SignedListingPhotoUploadResponse }>(
    `/listings/${encodeURIComponent(listingId)}/media/sign`,
    {
      method: 'POST',
      token,
      body: JSON.stringify(input),
    },
  ).then((data) => data.upload);

export const completePhotoUpload = (
  token: string,
  listingId: string,
  input: CompleteListingPhotoUploadRequest,
) =>
  apiFetch<{ media: OwnerMediaDto }>(`/listings/${encodeURIComponent(listingId)}/media/complete`, {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.media);

export const listListingMedia = (token: string, listingId: string) =>
  apiFetch<ListingMediaListResponse>(`/listings/${encodeURIComponent(listingId)}/media`, {
    method: 'GET',
    token,
  });

export const reorderListingMedia = (
  token: string,
  listingId: string,
  input: { version: number; orderedMediaIds: string[] },
) =>
  apiFetch<ListingMediaListResponse>(`/listings/${encodeURIComponent(listingId)}/media/order`, {
    method: 'PATCH',
    token,
    body: JSON.stringify(input),
  });

export const deleteListingMedia = (
  token: string,
  listingId: string,
  mediaId: string,
  idempotencyKey: string,
) =>
  apiFetch<{ removed: true }>(
    `/listings/${encodeURIComponent(listingId)}/media/${encodeURIComponent(mediaId)}`,
    {
      method: 'DELETE',
      token,
      idempotencyKey,
      body: JSON.stringify({ reason: 'owner removed photo' }),
    },
  );

export const submitListingDraft = (
  token: string,
  listingId: string,
  deviceId: string,
  idempotencyKey: string,
  input: PublisherDeclarationAcceptanceRequest,
) =>
  apiFetch<{ submission: ListingSubmissionResult }>(
    `/listings/${encodeURIComponent(listingId)}/submit`,
    {
      method: 'POST',
      token,
      idempotencyKey,
      headers: { 'X-Device-Id': deviceId },
      body: JSON.stringify(input),
    },
  ).then((data) => data.submission);

export const validateLocalPhotoAsset = (asset: LocalPhotoAsset) => {
  if (!isSupportedPhotoMimeType(asset.mimeType)) {
    return 'Use a JPG, PNG, WebP, or AVIF photo.';
  }
  if (asset.sizeBytes <= 0 || asset.sizeBytes > 20_000_000) {
    return 'Photo must be under 20 MB.';
  }
  if (asset.width <= 0 || asset.height <= 0) {
    return 'Photo dimensions could not be read.';
  }
  return null;
};

export const uploadListingPhoto = async (
  token: string,
  listingId: string,
  asset: LocalPhotoAsset,
  guidedLabel: GuidedPhotoLabel,
  directUpload: (upload: SignedListingPhotoUploadResponse, asset: LocalPhotoAsset) => Promise<UploadedProviderAsset> =
    uploadToProvider,
) => {
  const validation = validateLocalPhotoAsset(asset);
  if (validation) throw new Error(validation);
  const signed = await requestSignedPhotoUpload(token, listingId, {
    fileName: asset.fileName,
    mimeType: asset.mimeType as ListingPhotoMimeType,
    sizeBytes: asset.sizeBytes,
    guidedLabel,
  });
  const uploaded = await directUpload(signed, asset);
  await completePhotoUpload(token, listingId, {
    publicId: uploaded.publicId,
    version: uploaded.version,
    signature: uploaded.signature,
    signedUploadTimestamp: signed.params.timestamp,
    signedUploadSignature: signed.params.signature,
    resourceType: 'image',
    format: uploaded.format,
    mimeType: uploaded.mimeType,
    bytes: uploaded.bytes,
    width: uploaded.width,
    height: uploaded.height,
    originalFilename: uploaded.originalFilename ?? asset.fileName,
    guidedLabel,
  });
  return listListingMedia(token, listingId);
};

const uploadToProvider = async (
  upload: SignedListingPhotoUploadResponse,
  asset: LocalPhotoAsset,
): Promise<UploadedProviderAsset> => {
  const form = new FormData();
  form.append('file', { uri: asset.uri, name: asset.fileName, type: asset.mimeType } as unknown as Blob);
  form.append('api_key', upload.params.apiKey);
  form.append('timestamp', String(upload.params.timestamp));
  form.append('signature', upload.params.signature);
  form.append('public_id', upload.params.publicId);
  form.append('overwrite', String(upload.params.overwrite));
  form.append('unique_filename', String(upload.params.uniqueFilename));
  form.append('use_filename', String(upload.params.useFilename));

  const response = await fetch(upload.uploadUrl, { method: 'POST', body: form });
  const body = (await response.json()) as Partial<{
    public_id: string;
    version: number;
    signature: string;
    resource_type: string;
    format: string;
    bytes: number;
    width: number;
    height: number;
    original_filename: string;
  }>;
  if (!response.ok) throw new Error('Photo upload failed. Please try again.');
  const mimeType = asset.mimeType as ListingPhotoMimeType;
  if (!isSupportedPhotoMimeType(mimeType)) throw new Error('Unsupported photo type.');
  return {
    publicId: body.public_id ?? upload.publicId,
    version: requireNumber(body.version),
    signature: requireString(body.signature),
    resourceType: 'image',
    format: normalizeFormat(body.format, asset.fileName),
    mimeType,
    bytes: requireNumber(body.bytes),
    width: requireNumber(body.width),
    height: requireNumber(body.height),
    originalFilename: body.original_filename ?? asset.fileName,
  };
};

const isSupportedPhotoMimeType = (mimeType: string): mimeType is ListingPhotoMimeType =>
  approvedListingPhotoMimeTypes.includes(mimeType as ListingPhotoMimeType);

const requireNumber = (value: number | undefined) => {
  if (typeof value !== 'number') throw new Error('Photo provider response was incomplete.');
  return value;
};

const requireString = (value: string | undefined) => {
  if (!value) throw new Error('Photo provider response was incomplete.');
  return value;
};

const normalizeFormat = (format: string | undefined, fileName: string): ListingPhotoFormat => {
  const raw = (format ?? fileName.split('.').pop() ?? '').toLowerCase();
  if (raw === 'jpg' || raw === 'jpeg' || raw === 'png' || raw === 'webp' || raw === 'avif') {
    return raw;
  }
  throw new Error('Unsupported photo format.');
};
