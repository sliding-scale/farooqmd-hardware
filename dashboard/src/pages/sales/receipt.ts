// Receipt printing and bill maths, shared by the POS screen and the invoice form.

// Sizes the printed page to the receipt so roll printers don't feed a full sheet.
function fitPrintPageToReceipt() {
  const sheet = document.querySelector<HTMLElement>(".receipt-sheet");
  const heightMm = sheet ? Math.ceil((sheet.scrollHeight * 25.4) / 96) + 6 : 200;
  let style = document.getElementById("receipt-page-size");
  if (!style) {
    style = document.createElement("style");
    style.id = "receipt-page-size";
    document.head.appendChild(style);
  }
  style.textContent = `@page receipt { size: 80mm ${heightMm}mm; margin: 0; }`;
}

export function printReceiptNow() {
  fitPrintPageToReceipt();
  window.print();
}

export function amountOf(value: string) {
  if (value.trim() === "") return 0;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : Number.NaN;
}

export function lineRate(line: { price: string }) {
  const rate = amountOf(line.price);
  return Number.isFinite(rate) ? rate : 0;
}

export function lineAmount(line: { qty: number; price: string; discount?: number }) {
  const gross = Math.round(line.qty * lineRate(line) * 100) / 100;
  const off = line.discount && line.discount > 0 ? line.discount : 0;
  return Math.max(0, Math.round((gross - off) * 100) / 100);
}

export function billOf(lines: { qty: number; price: string; discount?: number }[], otherCharges: string, discount: string) {
  const subtotal = Math.round(lines.reduce((sum, line) => sum + lineAmount(line), 0) * 100) / 100;
  const charges = amountOf(otherCharges);
  const safeCharges = Number.isFinite(charges) ? charges : 0;
  const off = amountOf(discount);
  const safeDiscount = Number.isFinite(off) && off > 0 ? off : 0;
  const total = Math.max(0, Math.round((subtotal + safeCharges - safeDiscount) * 100) / 100);
  const quantity = lines.reduce((sum, line) => sum + line.qty, 0);
  return { subtotal, charges: safeCharges, discount: safeDiscount, total, quantity };
}
