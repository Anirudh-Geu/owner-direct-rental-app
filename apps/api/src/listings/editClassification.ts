import type {
  ListingCategory,
  ListingDraftCreateRequest,
} from '@rental/contracts';

import type { ListingDraftData } from './repository.js';

export type ListingEditClass = 'harmless' | 'material' | 'prohibited';

export interface ListingEditChangedField {
  path: string;
  classification: ListingEditClass;
  beforeSummary?: string;
  afterSummary?: string;
}

export interface ListingEditClassificationResult {
  classification: ListingEditClass;
  changedFields: ListingEditChangedField[];
}

type ListingComparable = ListingDraftData & { category: ListingCategory };

const harmlessAvailabilityPaths = new Set([
  'details.availabilityDate',
  'details.availableBeds',
  'details.bedAvailable',
  'details.roomAvailable',
  'details.unitAvailable',
]);

const materialRoots = new Set([
  'category',
  'title',
  'description',
  'location',
  'cost',
  'amenities',
  'details',
  'policies',
  'units',
  'zeroBrokerageClaimed',
]);

const privateValuePaths = [
  /^location\.address(?:\.|$)/,
  /^location\.approximateGeo(?:\.|$)/,
];

export const classifyListingEdit = (
  current: ListingComparable,
  proposed: ListingComparable,
): ListingEditClassificationResult => {
  const changedFields = changedLeafPaths(current, proposed).map((path) => {
    const classification = classifyPath(path, proposed);
    return {
      path,
      classification,
      ...summaryForChange(path, valueAtPath(current, path), valueAtPath(proposed, path)),
    };
  });
  const classification = changedFields.some((field) => field.classification === 'prohibited')
    ? 'prohibited'
    : changedFields.some((field) => field.classification === 'material')
      ? 'material'
      : 'harmless';
  return { classification, changedFields };
};

export const materialEditClassificationMatrix = {
  harmless: [
    'details.availabilityDate',
    'details.availableBeds',
    'details.bedAvailable',
    'details.roomAvailable',
    'details.unitAvailable',
    'units.*.availableBeds',
    'units.*.availabilityDate',
    'units.*.status',
  ],
  material: [
    'category',
    'title',
    'description',
    'location.*',
    'cost.*',
    'amenities',
    'details.* except harmless availability fields',
    'policies.*',
    'units.* except harmless unit availability/status fields',
    'zeroBrokerageClaimed when still true',
    'guided-photo/media changes',
  ],
  prohibited: [
    'zeroBrokerageClaimed changed away from true',
    'ownerId, publisherRole, status, version, audit, trust, provider, fingerprint, review, or actor fields',
    'ownership-document, identity-document, property-control, Aadhaar, registry, bill, tax, lease, or authorization-document fields',
    'guided-photo/media changes on live listings in Phase 3F',
  ],
} as const;

const classifyPath = (path: string, proposed: ListingComparable): ListingEditClass => {
  if (path === 'zeroBrokerageClaimed' && proposed.zeroBrokerageClaimed !== true) {
    return 'prohibited';
  }
  if (isHarmlessAvailabilityPath(path)) return 'harmless';
  const [root] = path.split('.');
  return root && materialRoots.has(root) ? 'material' : 'prohibited';
};

const isHarmlessAvailabilityPath = (path: string) => {
  if (harmlessAvailabilityPaths.has(path)) return true;
  return /^units\.\d+\.(availableBeds|availabilityDate|status)$/.test(path);
};

const changedLeafPaths = (left: unknown, right: unknown, prefix = ''): string[] => {
  if (deepEqual(left, right)) return [];
  if (!isPlainObject(left) && !Array.isArray(left)) return [prefix];
  if (!isPlainObject(right) && !Array.isArray(right)) return [prefix];
  if (Array.isArray(left) || Array.isArray(right)) {
    const leftArray = Array.isArray(left) ? left : [];
    const rightArray = Array.isArray(right) ? right : [];
    const max = Math.max(leftArray.length, rightArray.length);
    return Array.from({ length: max }, (_unused, index) =>
      changedLeafPaths(leftArray[index], rightArray[index], joinPath(prefix, String(index))),
    ).flat();
  }
  const keys = new Set([
    ...Object.keys(left as Record<string, unknown>),
    ...Object.keys(right as Record<string, unknown>),
  ]);
  return [...keys].flatMap((key) =>
    changedLeafPaths(
      (left as Record<string, unknown>)[key],
      (right as Record<string, unknown>)[key],
      joinPath(prefix, key),
    ),
  );
};

const summaryForChange = (path: string, before: unknown, after: unknown) => {
  if (privateValuePaths.some((pattern) => pattern.test(path))) {
    return { beforeSummary: summarizePresence(before), afterSummary: summarizePresence(after) };
  }
  return {
    beforeSummary: summarizeValue(before),
    afterSummary: summarizeValue(after),
  };
};

const summarizePresence = (value: unknown) => {
  if (value === undefined || value === null || value === '') return 'not set';
  return 'changed';
};

const summarizeValue = (value: unknown): string => {
  if (value === undefined || value === null || value === '') return 'not set';
  if (typeof value === 'string') return redactPersonalSummary(value).slice(0, 120);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
  if (isPlainObject(value)) return 'changed';
  return 'changed';
};

const redactPersonalSummary = (value: string) =>
  value
    .trim()
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(?:\+?\d[\s().-]*){8,}/g, '[redacted-phone]');

const valueAtPath = (value: ListingComparable, path: string): unknown =>
  path.split('.').reduce<unknown>((cursor, key) => {
    if (cursor === undefined || cursor === null) return undefined;
    if (Array.isArray(cursor)) return cursor[Number(key)];
    if (typeof cursor === 'object') return (cursor as Record<string, unknown>)[key];
    return undefined;
  }, value);

const joinPath = (prefix: string, key: string) => (prefix ? `${prefix}.${key}` : key);

const deepEqual = (left: unknown, right: unknown) =>
  JSON.stringify(normalizeComparable(left)) === JSON.stringify(normalizeComparable(right));

const normalizeComparable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normalizeComparable);
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter((entry): entry is [string, unknown] => entry[1] !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, normalizeComparable(item)]),
    );
  }
  return value;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export type ListingEditPatch = Partial<ListingDraftCreateRequest>;
