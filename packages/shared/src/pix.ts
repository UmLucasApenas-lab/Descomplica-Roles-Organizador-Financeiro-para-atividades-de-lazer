export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';

const CPF_REGEX = /^\d{11}$/;
const CNPJ_REGEX = /^\d{14}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^\+55\d{10,11}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizePixKey(type: PixKeyType, key: string): string {
  const trimmed = key.trim();
  if (type === 'cpf' || type === 'cnpj') {
    return trimmed.replace(/\D/g, '');
  }
  if (type === 'email') {
    return trimmed.toLowerCase();
  }
  if (type === 'phone') {
    const digits = trimmed.replace(/\D/g, '');
    if (trimmed.startsWith('+')) {
      return `+${digits}`;
    }
    return digits;
  }
  return trimmed.toLowerCase();
}

export function validatePixKey(type: PixKeyType, key: string): boolean {
  const normalized = normalizePixKey(type, key);
  switch (type) {
    case 'cpf':
      return CPF_REGEX.test(normalized);
    case 'cnpj':
      return CNPJ_REGEX.test(normalized);
    case 'email':
      return EMAIL_REGEX.test(normalized);
    case 'phone':
      return PHONE_REGEX.test(normalized);
    case 'random':
      return UUID_REGEX.test(normalized);
    default:
      return false;
  }
}
