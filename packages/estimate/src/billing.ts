function integer(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Expected a nonnegative safe integer.");
  return BigInt(value);
}
function safe(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error("Financial calculation overflow.");
  return result;
}
const ceil = (n: bigint, d: bigint) => (n + d - BigInt(1)) / d;

/** USD micros to cents, rounded up so cost is not understated. */
export function usdMicrosToMinor(micros: number): number {
  return safe(ceil(integer(micros), BigInt(10000)));
}
export function averageCostMicros(total: number, count: number): number | null {
  const n = integer(total),
    d = integer(count);
  return d === BigInt(0) ? null : safe(ceil(n, d));
}
export function billingMargin(input: {
  priceMinor: number;
  credits: number;
  costMicrosPerCredit: number;
  feeBps: number;
  feeFixedMinor: number;
  taxBps: number;
}) {
  const price = integer(input.priceMinor),
    tax = integer(input.taxBps),
    fee = integer(input.feeBps);
  if (tax > BigInt(10000) || fee > BigInt(10000)) throw new Error("Basis points exceed 100%.");
  const revenueMinor = safe((price * BigInt(10000)) / (BigInt(10000) + tax));
  const feeMinor = safe(ceil(price * fee, BigInt(10000)) + integer(input.feeFixedMinor));
  const aiCostMinor = safe(
    ceil(integer(input.credits) * integer(input.costMicrosPerCredit), BigInt(10000)),
  );
  const contributionMinor = revenueMinor - feeMinor - aiCostMinor;
  const marginBps =
    revenueMinor === 0
      ? null
      : safeSigned((BigInt(contributionMinor) * BigInt(10000)) / BigInt(revenueMinor));
  return {
    revenueMinor,
    feeMinor,
    aiCostMinor,
    contributionMinor,
    marginBps,
    meetsTarget: marginBps !== null && marginBps >= 6000,
  };
}
function safeSigned(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new Error("Financial calculation overflow.");
  return result;
}

/** GPT-5.4 mini published USD rates, checked 2026-11-11: input .75/M,
 * cached .075/M, output 4.50/M. https://developers.openai.com/api/docs/models/gpt-5.4-mini */
export function miniAnalysisCostMicros(
  inputTokens: number,
  outputTokens: number,
  cachedTokens = 0,
): number {
  const input = integer(inputTokens),
    output = integer(outputTokens),
    cached = integer(cachedTokens);
  if (cached > input) throw new Error("Cached tokens exceed input tokens.");
  return safe(
    ceil(
      (input - cached) * BigInt(750) + cached * BigInt(75) + output * BigInt(4500),
      BigInt(1000),
    ),
  );
}

/** Verify a fixed USD product's pre-tax amount using integer minor units. */
export function paymentMatchesPrice(
  totalMinor: number,
  taxMinor: number | null,
  expectedMinor: number,
): boolean {
  const total = integer(totalMinor),
    tax = integer(taxMinor ?? 0),
    expected = integer(expectedMinor);
  return total >= tax && total - tax === expected;
}
