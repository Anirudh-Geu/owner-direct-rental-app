import {
  approvedListingPhotoMimeTypes,
  type CompleteListingPhotoUploadRequest,
  type GuidedPhotoLabel,
  type ListingCategory,
  type ListingEditableStateResponse,
  type ListingEditSubmitRequest,
  type ListingEditSubmitResult,
  type ListingDraftCreateRequest,
  type ListingDraftUpdateRequest,
  type ListingMediaListResponse,
  type ListingPhotoFormat,
  type ListingPhotoMimeType,
  type ListingRequirementsResponse,
  type ListingSubmissionResult,
  type OwnerDashboardResponse,
  type OwnerInventoryListResponse,
  type OwnerInventoryUnitCreateRequest,
  type OwnerInventoryUnitDto,
  type OwnerInventoryUnitPatchRequest,
  type OwnerListingOperationRequest,
  type OwnerListingDto,
  type OwnerMediaDto,
  type PublisherDeclarationAcceptanceRequest,
  type SignedListingPhotoUploadRequest,
  type SignedListingPhotoUploadResponse,
} from '@rental/contracts';
import { apiFetch } from '../auth/api';

const providerUploadTimeoutMs = 30_000;

export interface LocalPhotoAsset {
  uri: string;
  fileName: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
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

export const getOwnerDashboard = (token: string) =>
  apiFetch<OwnerDashboardResponse>('/listings/owner-dashboard', {
    method: 'GET',
    token,
  });

export const getListingDraft = (token: string, listingId: string) =>
  apiFetch<{ listing: OwnerListingDto }>(`/listings/${encodeURIComponent(listingId)}`, {
    method: 'GET',
    token,
  }).then((data) => data.listing);

export const getListingEditableState = (token: string, listingId: string) =>
  apiFetch<ListingEditableStateResponse>(`/listings/${encodeURIComponent(listingId)}/edit-state`, {
    method: 'GET',
    token,
  });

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

export const submitListingEdit = (
  token: string,
  listingId: string,
  idempotencyKey: string,
  input: ListingEditSubmitRequest,
) =>
  apiFetch<{ edit: ListingEditSubmitResult }>(`/listings/${encodeURIComponent(listingId)}/edit`, {
    method: 'POST',
    token,
    idempotencyKey,
    body: JSON.stringify(input),
  }).then((data) => data.edit);

export const getPendingListingRevision = (token: string, listingId: string) =>
  apiFetch<{ pendingRevision: OwnerListingDto['pendingRevision'] | null }>(
    `/listings/${encodeURIComponent(listingId)}/revisions/pending`,
    {
      method: 'GET',
      token,
    },
  ).then((data) => data.pendingRevision);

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

export const applyOwnerListingOperation = (
  token: string,
  listingId: string,
  operation: 'pause' | 'renew' | 'mark-rented' | 'republish',
  input: OwnerListingOperationRequest,
) =>
  apiFetch<{ listing: OwnerListingDto }>(
    `/listings/${encodeURIComponent(listingId)}/${operation}`,
    {
      method: 'POST',
      token,
      body: JSON.stringify(input),
    },
  ).then((data) => data.listing);

export const listInventoryUnits = (token: string, listingId: string) =>
  apiFetch<OwnerInventoryListResponse>(`/listings/${encodeURIComponent(listingId)}/units`, {
    method: 'GET',
    token,
  });

export const createInventoryUnit = (
  token: string,
  listingId: string,
  input: OwnerInventoryUnitCreateRequest,
) =>
  apiFetch<{ unit: OwnerInventoryUnitDto }>(`/listings/${encodeURIComponent(listingId)}/units`, {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  }).then((data) => data.unit);

export const updateInventoryUnit = (
  token: string,
  listingId: string,
  unitId: string,
  input: OwnerInventoryUnitPatchRequest,
) =>
  apiFetch<{ unit: OwnerInventoryUnitDto }>(
    `/listings/${encodeURIComponent(listingId)}/units/${encodeURIComponent(unitId)}`,
    {
      method: 'PATCH',
      token,
      body: JSON.stringify(input),
    },
  ).then((data) => data.unit);

export const deleteInventoryUnit = (token: string, listingId: string, unitId: string) =>
  apiFetch<{ removed: true }>(
    `/listings/${encodeURIComponent(listingId)}/units/${encodeURIComponent(unitId)}`,
    {
      method: 'DELETE',
      token,
    },
  );

export type LocalPhotoMetadataReader = (
  asset: LocalPhotoAsset,
) => Promise<Pick<LocalPhotoAsset, 'mimeType' | 'sizeBytes'>>;

export const validateLocalPhotoAsset = (
  asset: LocalPhotoAsset,
  policy?: { maxBytes?: number; allowedMimeTypes?: readonly ListingPhotoMimeType[] },
) => {
  if (asset.mimeType && !isSupportedPhotoMimeType(asset.mimeType)) {
    return 'Use a JPG, PNG, WebP, or AVIF photo.';
  }
  const maxBytes = policy?.maxBytes ?? 20_000_000;
  if (asset.sizeBytes !== undefined && (asset.sizeBytes <= 0 || asset.sizeBytes > maxBytes)) {
    return `Photo must be under ${Math.floor(maxBytes / 1_000_000)} MB.`;
  }
  if (
    asset.mimeType &&
    policy?.allowedMimeTypes &&
    !policy.allowedMimeTypes.includes(asset.mimeType as ListingPhotoMimeType)
  ) {
    return 'This photo type is not allowed for this upload.';
  }
  if (asset.width !== undefined && asset.width <= 0) {
    return 'Photo width could not be read.';
  }
  if (asset.height !== undefined && asset.height <= 0) {
    return 'Photo height could not be read.';
  }
  return null;
};

export const uploadListingPhoto = async (
  token: string,
  listingId: string,
  asset: LocalPhotoAsset,
  guidedLabel: GuidedPhotoLabel,
  directUpload: (
    upload: SignedListingPhotoUploadResponse,
    asset: LocalPhotoAsset,
  ) => Promise<UploadedProviderAsset> = uploadToProvider,
  readMetadata: LocalPhotoMetadataReader = readLocalPhotoMetadata,
) => {
  const prepared = await prepareLocalPhotoAsset(asset, readMetadata);
  const validation = validateLocalPhotoAsset(prepared);
  if (validation) throw new Error(validation);
  const signed = await requestSignedPhotoUpload(token, listingId, {
    fileName: prepared.fileName,
    mimeType: prepared.mimeType as ListingPhotoMimeType,
    sizeBytes: prepared.sizeBytes,
    guidedLabel,
  });
  const policyValidation = validateLocalPhotoAsset(prepared, {
    maxBytes: signed.maxBytes,
    allowedMimeTypes: signed.allowedMimeTypes,
  });
  if (policyValidation) throw new Error(policyValidation);
  const uploaded = await directUpload(signed, prepared);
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
    originalFilename: uploaded.originalFilename ?? prepared.fileName,
    guidedLabel,
  });
  return listListingMedia(token, listingId);
};

const prepareLocalPhotoAsset = async (
  asset: LocalPhotoAsset,
  readMetadata: LocalPhotoMetadataReader,
): Promise<LocalPhotoAsset & { mimeType: ListingPhotoMimeType; sizeBytes: number }> => {
  const metadata = asset.mimeType && asset.sizeBytes !== undefined ? {} : await readMetadata(asset);
  const mimeType = asset.mimeType ?? metadata.mimeType;
  const sizeBytes = asset.sizeBytes ?? metadata.sizeBytes;
  if (!mimeType) throw new Error('Photo type could not be checked.');
  if (sizeBytes === undefined) throw new Error('Photo size could not be checked.');
  if (!isSupportedPhotoMimeType(mimeType)) throw new Error('Use a JPG, PNG, WebP, or AVIF photo.');
  return { ...asset, ...metadata, mimeType, sizeBytes };
};

const readLocalPhotoMetadata: LocalPhotoMetadataReader = async (asset) => {
  const response = await fetch(asset.uri);
  const blob = await response.blob();
  return {
    ...(blob.type || asset.mimeType ? { mimeType: blob.type || asset.mimeType } : {}),
    ...(blob.size || asset.sizeBytes ? { sizeBytes: blob.size || asset.sizeBytes } : {}),
  };
};

const uploadToProvider = async (
  upload: SignedListingPhotoUploadResponse,
  asset: LocalPhotoAsset,
): Promise<UploadedProviderAsset> => {
  validateUploadTarget(upload);
  const form = new FormData();
  form.append('file', {
    uri: asset.uri,
    name: asset.fileName,
    type: asset.mimeType,
  } as unknown as Blob);
  form.append('api_key', upload.params.apiKey);
  form.append('timestamp', String(upload.params.timestamp));
  form.append('signature', upload.params.signature);
  form.append('public_id', upload.params.publicId);
  form.append('overwrite', String(upload.params.overwrite));
  form.append('unique_filename', String(upload.params.uniqueFilename));
  form.append('use_filename', String(upload.params.useFilename));
  if (upload.provider === 'memory') {
    if (asset.width !== undefined) form.append('width', String(asset.width));
    if (asset.height !== undefined) form.append('height', String(asset.height));
  }

  const response = await providerFetch(upload.uploadUrl, { method: 'POST', body: form });
  if (!response.ok) throw new Error(providerFailureMessage(response.status));
  const body = (await parseProviderJson(response)) as Partial<{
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
  const mimeType = asset.mimeType;
  if (!mimeType || !isSupportedPhotoMimeType(mimeType)) throw new Error('Unsupported photo type.');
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

const validateUploadTarget = (upload: SignedListingPhotoUploadResponse) => {
  let target: URL;
  try {
    target = new URL(upload.uploadUrl);
  } catch {
    throw new Error('Photo upload is not configured correctly.');
  }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') {
    throw new Error('Photo upload is not configured correctly.');
  }
  const hostname = target.hostname.toLowerCase();
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  const apiHostname = apiBaseUrl ? new URL(apiBaseUrl).hostname.toLowerCase() : '';
  const localOnlyHosts = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1']);
  if (hostname.endsWith('.test') || (localOnlyHosts.has(hostname) && hostname !== apiHostname)) {
    throw new Error(
      'Photo upload target is not reachable from this device. Check media configuration.',
    );
  }
};

const providerFetch = async (url: string, init: RequestInit) => {
  const controller = typeof AbortController === 'undefined' ? undefined : new AbortController();
  const timeout = controller
    ? setTimeout(() => controller.abort(), providerUploadTimeoutMs)
    : undefined;
  try {
    return await fetch(url, { ...init, ...(controller ? { signal: controller.signal } : {}) });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Photo upload timed out. Check your connection and try again.');
    }
    throw new Error(
      'Photo upload could not reach the upload service. Check your connection and try again.',
    );
  } finally {
    if (timeout) clearTimeout(timeout);
  }
};

const parseProviderJson = async (response: Response) => {
  try {
    return await response.json();
  } catch {
    throw new Error('Photo provider response was incomplete.');
  }
};

const providerFailureMessage = (status: number) => {
  if (status === 400 || status === 415)
    return 'Photo upload was rejected. Check the file type and size.';
  if (status === 408 || status === 504)
    return 'Photo upload timed out. Check your connection and try again.';
  if (status >= 500) return 'Photo upload service is temporarily unavailable. Please try again.';
  return 'Photo upload failed. Please try again.';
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
