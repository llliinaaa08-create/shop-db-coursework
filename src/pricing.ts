// Розрахунки в копійках, щоб уникнути похибок округлення
export interface PricedLine {
  unitPriceCents: number;
  quantity: number;
}

export interface OrderTotals {
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
}

export function calculateOrderTotals(lines: readonly PricedLine[], discountPercent: number): OrderTotals {
  if (!Number.isInteger(discountPercent) || discountPercent < 0 || discountPercent > 100) {
    throw new RangeError('discountPercent має бути цілим числом від 0 до 100');
  }
  const subtotalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  const discountCents = Math.round((subtotalCents * discountPercent) / 100);
  return { subtotalCents, discountCents, totalCents: subtotalCents - discountCents };
}

// 1234567 -> "12345.67"
export function centsToDecimalString(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new RangeError('cents має бути невід\'ємним цілим числом');
  }
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  return `${whole}.${fraction}`;
}

// "12345.67" -> 1234567
export function decimalToCents(value: string | number): number {
  return Math.round(Number(value) * 100);
}
