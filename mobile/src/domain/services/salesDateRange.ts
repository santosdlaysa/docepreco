import type { Sale } from '../entities/Sale';

/** Converte a data digitada no app para um dia de calendário ISO. */
export function parseSalesDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (Number(year) < 1000 || date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  return `${year}-${month}-${day}`;
}

export function salesInRange(sales: Sale[], start: string, end: string): Sale[] {
  return sales.filter(sale => sale.saleDate >= start && sale.saleDate <= end);
}
