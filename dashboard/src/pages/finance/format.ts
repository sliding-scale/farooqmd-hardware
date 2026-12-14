export function formatRs(value: number) {
  const amount = new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(value));
  return value < 0 ? `Rs. -${amount}` : `Rs. ${amount}`;
}

export function formatSignedRs(value: number) {
  const amount = new Intl.NumberFormat("en-PK", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(value));
  return `${value < 0 ? "-" : "+"}Rs. ${amount}`;
}

export const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400";
