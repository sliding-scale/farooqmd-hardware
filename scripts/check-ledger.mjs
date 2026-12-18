// Checks the party ledger against the balances the rest of the app shows.
//
//   node scripts/check-ledger.mjs path/to/copy-of-shop.sqlite
//
// Always point it at a COPY of the shop database: opening the file adds any missing tables.
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const file = process.argv[2];
if (!file || !existsSync(file)) {
  console.error("Usage: node scripts/check-ledger.mjs <copy of shop.sqlite>");
  process.exit(1);
}
process.env.SHOP_SQLITE = resolve(file);

const { query } = await import("../local/engine.mjs");
const { all } = await import("../local/db.mjs");

const EVERYTHING = { from: 0, to: Number.MAX_SAFE_INTEGER };
const problems = [];
let checked = 0;

function near(a, b) {
  return Math.abs(a - b) < 0.011;
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function checkStatement(party, side, existingBalance) {
  const full = query("partyLedger:statement", { partyId: party._id, side, ...EVERYTHING });
  const label = `${party.name} (${party.code}) ${side}`;
  const moved = round(full.openingBalance + full.totals.debit - full.totals.credit);
  if (!near(moved, full.closingBalance)) {
    problems.push(`${label}: opening + debit − credit = ${moved}, closing = ${full.closingBalance}`);
  }
  if (!near(full.closingBalance, existingBalance)) {
    problems.push(`${label}: ledger closing ${full.closingBalance} ≠ app balance ${existingBalance}`);
  }
  const listed = query("partyLedger:parties", { side }).find((row) => row.id === party._id);
  if (listed && !near(listed.balance, full.closingBalance)) {
    problems.push(`${label}: picker balance ${listed.balance} ≠ ledger closing ${full.closingBalance}`);
  }
  // Splitting the range must carry the balance across exactly.
  if (full.rows.length > 1) {
    const middle = full.rows[Math.floor(full.rows.length / 2)].date;
    const first = query("partyLedger:statement", { partyId: party._id, side, from: 0, to: middle });
    const second = query("partyLedger:statement", { partyId: party._id, side, from: middle, to: EVERYTHING.to });
    if (!near(first.closingBalance, second.openingBalance)) {
      problems.push(`${label}: split at ${new Date(middle).toISOString()} closes ${first.closingBalance}, reopens ${second.openingBalance}`);
    }
    if (!near(second.closingBalance, full.closingBalance)) {
      problems.push(`${label}: split range closes ${second.closingBalance}, full range ${full.closingBalance}`);
    }
  }
  checked += 1;
  return full;
}

for (const party of all("parties")) {
  if (party.isWalkIn) continue;
  if (party.type !== "vendor") {
    checkStatement(party, "customer", query("invoices:balance", { customerId: party._id }));
  }
  if (party.type !== "customer") {
    // The app shows what the shop owes a vendor as a positive payable; in the ledger that is Cr (negative).
    const payable = query("purchases:payables", { vendorId: party._id });
    checkStatement(party, "vendor", -(payable?.balance ?? 0));
  }
}

// Money recorded against an invoice or bill should never be more than what it shows as paid.
const payments = all("payments");
for (const [table, key, direction] of [
  ["invoices", "invoiceId", "in"],
  ["purchases", "purchaseId", "out"],
]) {
  for (const doc of all(table)) {
    const linked = payments
      .filter((payment) => payment[key] === doc._id && payment.direction === direction && payment.note !== "POS sale")
      .reduce((sum, payment) => sum + payment.amount, 0);
    if (linked - doc.amountPaid > 0.011) {
      problems.push(`${doc.number}: payments add up to ${round(linked)} but it shows ${doc.amountPaid} paid`);
    }
  }
}

console.log(`Checked ${checked} ledger${checked === 1 ? "" : "s"}.`);
if (problems.length > 0) {
  console.log(`${problems.length} problem${problems.length === 1 ? "" : "s"}:`);
  for (const line of problems) console.log(`  - ${line}`);
  process.exit(1);
}
console.log("Every ledger matches the app's balances.");
