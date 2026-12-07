/** 1.234 => "1,2 N"; 12.500 => "12 N". */
export function compactCount(n: number): string {
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k < 10 ? k.toFixed(1).replace('.', ',').replace(',0', '') : Math.floor(k)} N`;
}
