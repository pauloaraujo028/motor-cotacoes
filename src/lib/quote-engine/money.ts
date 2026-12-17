/** Integer-only half-up division for non-negative monetary amounts. */
export function divideHalfUp(amount: number, divisor: number): number {
  if (
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isSafeInteger(divisor) ||
    divisor <= 0
  ) {
    throw new RangeError("Valores monetários e divisores devem ser inteiros não negativos.");
  }

  const numerator = BigInt(amount);
  const denominator = BigInt(divisor);
  return Number((numerator + denominator / BigInt(2)) / denominator);
}

function multiplyDivideHalfUp(
  amount: number,
  multiplier: number,
  divisor: number,
): number {
  if (
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isSafeInteger(multiplier) ||
    multiplier < 0 ||
    !Number.isSafeInteger(divisor) ||
    divisor <= 0
  ) {
    throw new RangeError("Valores monetários devem ser inteiros não negativos.");
  }
  const numerator = BigInt(amount) * BigInt(multiplier);
  const denominator = BigInt(divisor);
  return Number((numerator + denominator / BigInt(2)) / denominator);
}

export function percentageOf(amount: number, bps: number): number {
  return multiplyDivideHalfUp(amount, bps, 10_000);
}

export function applyCoupon(amount: number, couponPercent: number): number {
  return multiplyDivideHalfUp(amount, 100 - couponPercent, 100);
}
