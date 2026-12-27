import type { PixRequest } from './adminApi';

// The HTTP payload is not checked by TypeScript at runtime.
export function parseAdminPixRequests(value: unknown): PixRequest[] {
  if (!Array.isArray(value) || value.some(row =>
    !row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id.trim()
  )) {
    throw new Error('A lista de PIX retornou dados inválidos. Tente atualizar novamente.');
  }
  return value as PixRequest[];
}

export function adminPixStatusKey(value: unknown): 'pending' | 'approved' | 'rejected' | 'expired' | 'unknown' {
  switch (value) {
    case 'pending': case 'approved': case 'rejected': case 'expired': return value;
    default: return 'unknown';
  }
}

export function adminPixText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

export function formatAdminPixAmount(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? (value / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : 'Valor não informado';
}

export function formatAdminPixDate(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return 'Data não informada';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Data não informada' : date.toLocaleString('pt-BR');
}
