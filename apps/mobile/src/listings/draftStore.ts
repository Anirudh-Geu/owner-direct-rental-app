import * as SecureStore from 'expo-secure-store';
import type { ListingCategory } from '@rental/contracts';
import type { WizardStep } from './wizardState';

const draftReferenceKey = 'listings.currentDraftReference';

export interface StoredDraftReference {
  listingId: string;
  category: ListingCategory;
  version: number;
  step: WizardStep;
  updatedAt: string;
}

export const saveDraftReference = async (reference: StoredDraftReference) => {
  await SecureStore.setItemAsync(draftReferenceKey, JSON.stringify(reference));
};

export const loadDraftReference = async () => {
  const raw = await SecureStore.getItemAsync(draftReferenceKey);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredDraftReference;
  } catch {
    await clearDraftReference();
    return null;
  }
};

export const clearDraftReference = async () => {
  await SecureStore.deleteItemAsync(draftReferenceKey);
};
