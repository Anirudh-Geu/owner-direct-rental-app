import { createHash, randomUUID } from 'node:crypto';

export const hashSensitiveValue = (value: string, pepper?: string) =>
  createHash('sha256').update(JSON.stringify([pepper ?? '', value.trim().toLowerCase()])).digest('hex');

export const maskPhoneNumber = (phoneNumber: string) => {
  const trimmed = phoneNumber.trim();
  if (trimmed.length <= 6) return '******';
  return `${trimmed.slice(0, 3)}******${trimmed.slice(-2)}`;
};

export const opaqueId = () => randomUUID();
