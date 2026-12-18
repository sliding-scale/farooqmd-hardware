export type LedgerSide = "customer" | "vendor";

const amountFormat = new Intl.NumberFormat("en-PK", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// A money cell: two decimals, and empty instead of 0.00 so debits and credits stand out.
export function formatAmount(value: number) {
  return Math.abs(value) < 0.005 ? "" : amountFormat.format(value);
}

// A balance with Dr or Cr. Above zero the party owes the shop (Dr); below zero the shop owes them (Cr).
export function formatBalance(value: number) {
  if (Math.abs(value) < 0.005) return "0.00";
  return `${amountFormat.format(Math.abs(value))} ${value > 0 ? "Dr" : "Cr"}`;
}

export function formatRsBalance(value: number) {
  return `Rs. ${formatBalance(value)}`;
}

// 07-09-2026, as accounting statements show it.
export function formatLedgerDate(value: number) {
  const date = new Date(value);
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}-${month}-${date.getFullYear()}`;
}

export function inputFor(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function parts(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return null;
  return { year, month, day };
}

// Start of the From day, in local time. An empty From means from the beginning.
export function rangeStart(value: string) {
  const date = parts(value);
  return date ? new Date(date.year, date.month - 1, date.day).getTime() : 0;
}

// Start of the day after To, so the whole To day is included. An empty To means no end.
export function rangeEnd(value: string) {
  const date = parts(value);
  return date ? new Date(date.year, date.month - 1, date.day + 1).getTime() : Number.MAX_SAFE_INTEGER;
}

export function inputLabel(value: string) {
  const date = parts(value);
  return date ? formatLedgerDate(new Date(date.year, date.month - 1, date.day).getTime()) : "";
}

export type QuickRange = "month" | "lastMonth" | "year" | "all";

export const quickRanges: { value: QuickRange; label: string }[] = [
  { value: "month", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "year", label: "This year" },
  { value: "all", label: "All" },
];

// The financial year runs from 1 July to 30 June.
export function quickRange(range: QuickRange, now = new Date()) {
  const today = inputFor(now);
  if (range === "month") return { from: inputFor(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
  if (range === "lastMonth") {
    return {
      from: inputFor(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
      to: inputFor(new Date(now.getFullYear(), now.getMonth(), 0)),
    };
  }
  if (range === "year") {
    const start = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    return { from: inputFor(new Date(start, 6, 1)), to: today };
  }
  return { from: "", to: today };
}

type CsvRow = {
  date: number;
  type: string;
  voucher: string;
  account: string;
  debit: number;
  credit: number;
  balance: number;
  reconciled: boolean;
  remark: string;
  narration: string;
};

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function plain(value: number) {
  return Math.abs(value) < 0.005 ? "" : value.toFixed(2);
}

function drCr(value: number) {
  if (Math.abs(value) < 0.005) return "";
  return value > 0 ? "Dr" : "Cr";
}

// A CSV that opens in Excel: UTF-8 with a BOM, plain numbers, and the balance split into amount and Dr/Cr.
export function ledgerCsv(statement: {
  party: { name: string; code: string };
  openingBalance: number;
  closingBalance: number;
  totals: { debit: number; credit: number };
  rows: CsvRow[];
}, period: string) {
  const lines: (string | number)[][] = [
    ["Account Ledger", `${statement.party.name} [${statement.party.code}]`],
    ["Period", period],
    [],
    ["Date", "Type", "Vch/Bill No", "Account", "Debit (Rs.)", "Credit (Rs.)", "Balance (Rs.)", "Dr/Cr", "Reco.", "Reconciliation Remark", "Narration"],
    ["", "Opening", "", "Opening Balance", "", "", Math.abs(statement.openingBalance).toFixed(2), drCr(statement.openingBalance), "", "", ""],
    ...statement.rows.map((row) => [
      formatLedgerDate(row.date),
      row.type,
      row.voucher,
      row.account,
      plain(row.debit),
      plain(row.credit),
      Math.abs(row.balance).toFixed(2),
      drCr(row.balance),
      row.reconciled ? "Yes" : "No",
      row.remark,
      row.narration,
    ]),
    ["", "Total", "", "", statement.totals.debit.toFixed(2), statement.totals.credit.toFixed(2), "", "", "", "", ""],
    ["", "Closing", "", "Closing Balance", "", "", Math.abs(statement.closingBalance).toFixed(2), drCr(statement.closingBalance), "", "", ""],
  ];
  return `\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export function downloadText(fileName: string, text: string, type = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
