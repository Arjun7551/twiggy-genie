export const HIGH_VALUE_CONFIRMATION_THRESHOLD = 2000;

export function requiresHighValueConfirmation(totalAmount: number): boolean {
  return Number.isFinite(totalAmount) && totalAmount > HIGH_VALUE_CONFIRMATION_THRESHOLD;
}
