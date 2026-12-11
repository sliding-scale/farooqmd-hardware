export function formatMoney(value: number) {
  const hasCents = Math.round(value * 100) % 100 !== 0;
  const amount = new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(value);
  return `Rs. ${amount}`;
}
