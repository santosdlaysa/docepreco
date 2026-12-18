import type { Sale } from './userApi';

/** Filtra dias de calendário ISO, incluindo as duas extremidades. */
export function salesInDateRange(sales: Sale[], start: string, end: string): Sale[] {
  return sales.filter(sale => (!start || sale.saleDate >= start) && (!end || sale.saleDate <= end));
}
