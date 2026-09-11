import * as SecureStore from 'expo-secure-store';
import type { UserDto } from '@rental/contracts';

const tokenKey = 'auth.identityToken';
const userKey = 'auth.user';

export const saveSession = async (identityToken: string, user: UserDto) => {
  await SecureStore.setItemAsync(tokenKey, identityToken);
  await SecureStore.setItemAsync(userKey, JSON.stringify(user));
};

export const loadSession = async () => {
  const [identityToken, userJson] = await Promise.all([SecureStore.getItemAsync(tokenKey), SecureStore.getItemAsync(userKey)]);
  if (!identityToken || !userJson) return null;
  return { identityToken, user: JSON.parse(userJson) as UserDto };
};

export const clearSession = async () => {
  await Promise.all([SecureStore.deleteItemAsync(tokenKey), SecureStore.deleteItemAsync(userKey)]);
};
