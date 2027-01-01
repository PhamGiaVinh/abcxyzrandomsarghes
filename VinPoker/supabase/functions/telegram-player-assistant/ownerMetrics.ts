export function percentage(part: number, total: number) {
  if (!total) return "Không áp dụng";
  // Reserve 0% and 100% for exact outcomes, even for very large cohorts.
  const n = BigInt(total);
  const tenths = (BigInt(part) * 1000n + n / 2n) / n;
  if (tenths === 0n && part > 0) return "<0,1%";
  if (tenths === 1000n && part < total) return ">99,9%";
  return (Number(tenths) / 10).toLocaleString("vi-VN") + "%";
}

export function averageUsd(micros: bigint, count: number, unit = " USD") {
  if (!count) return "Không áp dụng";
  const n = BigInt(count);
  const rounded = (micros + n / 2n) / n;
  if (!rounded && micros > 0n) return "<0,000001" + unit;
  const digits = rounded.toString().padStart(7, "0");
  return digits.slice(0, -6) + "," + digits.slice(-6) + unit;
}
