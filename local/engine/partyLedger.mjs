import { all, enqueue, get, patch } from "../db.mjs";
import { bankKey, isRefunded, returnCredit } from "./shared.mjs";

// A party ledger is worked out from the records the shop already keeps, so it always agrees
// with invoices, bills and balances. Balance is debit minus credit: above zero the party owes the shop (receivable), below zero the shop owes them (payable).
// Keep this file in step with backend/convex/partyLedger.ts.

const CASH = "Cash in Hand";
const UNASSIGNED_BANK = "Bank (unassigned)";
// Notes the app writes by itself; they say nothing the row does not already show.
const autoNotes = new Set([
  "POS sale",
  "Invoice payment",
  "Invoice payment (cash)",
  "Invoice payment (bank)",
  "Marked as paid",
  "Paid with purchase order",
  "Dues payment",
]);
const rank = { Sale: 1, Pur: 1, Rcpt: 2, Pymt: 2, SlRt: 3, PRt: 3, Rfnd: 4 };

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function narrationOf(note) {
  const text = String(note ?? "").trim();
  return text && !autoNotes.has(text) ? text : "";
}

function accountLabel(account) {
  const title = String(account.accountTitle ?? "").trim();
  if (!title || title.toLowerCase() === account.bankName.trim().toLowerCase()) return account.bankName;
  return `${account.bankName} – ${title}`;
}

// The same matching Finance uses: the bank name must equal exactly one account's bank name or title.
function bankByName(accounts, bankName) {
  const needle = String(bankName ?? "").trim().toLowerCase();
  if (!needle) return null;
  const matches = accounts.filter((account) => {
    const bank = account.bankName.trim().toLowerCase();
    const title = String(account.accountTitle ?? "").trim().toLowerCase();
    return bank === needle || title === needle;
  });
  return matches.length === 1 ? matches[0] : null;
}

function bankByKey(accounts, key) {
  if (!key) return null;
  return accounts.find((account) => bankKey(account) === key) ?? null;
}

function splitBank(invoice) {
  return (invoice.bankPaid ?? 0) > 0 ? Math.min(invoice.total, invoice.bankPaid ?? 0) : 0;
}

function receiptAccount(payment, invoice, accounts) {
  const method = payment.method ?? (invoice ? (splitBank(invoice) > 0 ? "cash" : (invoice.paymentMethod ?? "cash")) : "cash");
  if (method === "cash") return CASH;
  const account = bankByName(accounts, payment.bankName) ?? (invoice ? bankByKey(accounts, invoice.bankAccount) : null);
  return account ? accountLabel(account) : UNASSIGNED_BANK;
}

function paymentAccount(payment, accounts) {
  if ((payment.method ?? "cash") === "cash") return CASH;
  const account = bankByName(accounts, payment.bankName);
  return account ? accountLabel(account) : UNASSIGNED_BANK;
}

function refundAccount(refundMethod, bankName, accounts) {
  if (refundMethod === "cash") return CASH;
  const account = bankByName(accounts, bankName);
  return account ? accountLabel(account) : UNASSIGNED_BANK;
}

function draft(fields) {
  return {
    ...fields,
    rank: rank[fields.type],
    debit: roundMoney(fields.debit ?? 0),
    credit: roundMoney(fields.credit ?? 0),
  };
}

function customerRows(invoices, payments, returns, accounts, partyId) {
  const rows = [];
  const invoicesById = new Map(invoices.map((invoice) => [invoice._id, invoice]));
  const linked = new Map();
  for (const invoice of invoices) {
    rows.push(
      draft({
        date: invoice.date,
        created: invoice._creationTime,
        type: "Sale",
        voucher: invoice.number,
        sourceType: "invoice",
        sourceId: invoice._id,
        part: "",
        account: "Sales",
        debit: invoice.total,
        narration: String(invoice.notes ?? "").trim(),
      }),
    );
  }
  for (const payment of payments) {
    if (payment.direction !== "in" || payment.note === "POS sale") continue;
    // A payment on an invoice follows the invoice, even if the invoice moved to another customer.
    const invoice = payment.invoiceId ? invoicesById.get(payment.invoiceId) : undefined;
    if (payment.invoiceId ? !invoice : payment.partyId !== partyId) continue;
    if (invoice) linked.set(invoice._id, (linked.get(invoice._id) ?? 0) + payment.amount);
    rows.push(
      draft({
        date: payment.date,
        created: payment._creationTime,
        type: "Rcpt",
        voucher: payment.number ?? "",
        sourceType: "payment",
        sourceId: payment._id,
        part: "",
        account: receiptAccount(payment, invoice, accounts),
        credit: payment.amount,
        narration: [narrationOf(payment.note), invoice ? `Against ${invoice.number}` : ""].filter(Boolean).join(" · "),
      }),
    );
  }
  // Money taken at the sale itself (POS) is kept on the invoice, not as a payment record.
  for (const invoice of invoices) {
    const paidAtSale = roundMoney(invoice.amountPaid - (linked.get(invoice._id) ?? 0));
    if (paidAtSale <= 0.004) continue;
    const bank = splitBank(invoice) > 0 ? Math.min(paidAtSale, splitBank(invoice)) : 0;
    const base = {
      date: invoice.date,
      created: invoice._creationTime,
      type: "Rcpt",
      voucher: invoice.number,
      sourceType: "invoice",
      sourceId: invoice._id,
      narration: "Paid at sale",
    };
    if (bank > 0) {
      const account = bankByKey(accounts, invoice.bankAccount);
      rows.push(draft({ ...base, part: "paid-bank", account: account ? accountLabel(account) : UNASSIGNED_BANK, credit: bank }));
    }
    const rest = roundMoney(paidAtSale - bank);
    if (rest > 0) {
      const method = bank > 0 ? "cash" : (invoice.paymentMethod ?? "cash");
      const account = method === "cash" ? null : bankByKey(accounts, invoice.bankAccount);
      rows.push(
        draft({
          ...base,
          part: "paid",
          account: method === "cash" ? CASH : account ? accountLabel(account) : UNASSIGNED_BANK,
          credit: rest,
        }),
      );
    }
  }
  for (const row of returns) {
    const base = { date: row.date, created: row._creationTime, voucher: row.number, sourceType: "salesReturn", sourceId: row._id };
    rows.push(draft({ ...base, type: "SlRt", part: "", account: "Sales", credit: row.total, narration: String(row.notes ?? "").trim() }));
    if (isRefunded("customer", row.refundMethod)) {
      // Split refund (cash + bank): the bank part through the named account, the rest in cash.
      const bankPart = row.refundMethod === "cash" && (row.bankAmount ?? 0) > 0 ? Math.min(row.total, row.bankAmount ?? 0) : 0;
      if (bankPart > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund-bank",
            account: refundAccount("bank", row.bankName, accounts),
            debit: bankPart,
            narration: "Refund paid",
          }),
        );
      }
      const rest = roundMoney(row.total - bankPart);
      if (rest > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund",
            account: refundAccount(row.refundMethod, row.bankName, accounts),
            debit: rest,
            narration: "Refund paid",
          }),
        );
      }
    }
  }
  return rows;
}

function vendorRows(purchases, payments, returns, accounts, partyId) {
  const rows = [];
  const purchasesById = new Map(purchases.map((purchase) => [purchase._id, purchase]));
  const linked = new Map();
  for (const purchase of purchases) {
    rows.push(
      draft({
        date: purchase.date,
        created: purchase._creationTime,
        type: "Pur",
        voucher: purchase.number,
        sourceType: "purchase",
        sourceId: purchase._id,
        part: "",
        account: "Purchases",
        credit: purchase.total,
        narration: String(purchase.memo ?? "").trim(),
      }),
    );
  }
  for (const payment of payments) {
    if (payment.direction !== "out") continue;
    const purchase = payment.purchaseId ? purchasesById.get(payment.purchaseId) : undefined;
    if (payment.purchaseId ? !purchase : payment.partyId !== partyId) continue;
    if (purchase) linked.set(purchase._id, (linked.get(purchase._id) ?? 0) + payment.amount);
    const reference = String(payment.reference ?? "").trim();
    rows.push(
      draft({
        date: payment.date,
        created: payment._creationTime,
        type: "Pymt",
        voucher: payment.number ?? "",
        sourceType: "payment",
        sourceId: payment._id,
        part: "",
        account: paymentAccount(payment, accounts),
        debit: payment.amount,
        narration: [narrationOf(payment.note), purchase ? `Against ${purchase.number}` : "", reference ? `Ref: ${reference}` : ""]
          .filter(Boolean)
          .join(" · "),
      }),
    );
  }
  // Older bills may show money paid with no payment record behind it.
  for (const purchase of purchases) {
    const paidWithBill = roundMoney(purchase.amountPaid - (linked.get(purchase._id) ?? 0));
    if (paidWithBill <= 0.004) continue;
    rows.push(
      draft({
        date: purchase.date,
        created: purchase._creationTime,
        type: "Pymt",
        voucher: purchase.number,
        sourceType: "purchase",
        sourceId: purchase._id,
        part: "paid",
        account: CASH,
        debit: paidWithBill,
        narration: "Paid with bill",
      }),
    );
  }
  for (const row of returns) {
    const base = { date: row.date, created: row._creationTime, voucher: row.number, sourceType: "purchaseReturn", sourceId: row._id };
    rows.push(draft({ ...base, type: "PRt", part: "", account: "Purchases", debit: row.total, narration: String(row.notes ?? "").trim() }));
    if (isRefunded("vendor", row.refundMethod)) {
      // Split refund (cash + bank): the bank part through the named account, the rest in cash.
      const bankPart = row.refundMethod === "cash" && (row.bankAmount ?? 0) > 0 ? Math.min(row.total, row.bankAmount ?? 0) : 0;
      if (bankPart > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund-bank",
            account: refundAccount("bank", row.bankName, accounts),
            credit: bankPart,
            narration: "Refund received",
          }),
        );
      }
      const rest = roundMoney(row.total - bankPart);
      if (rest > 0) {
        rows.push(
          draft({
            ...base,
            type: "Rfnd",
            part: "refund",
            account: refundAccount(row.refundMethod, row.bankName, accounts),
            credit: rest,
            narration: "Refund received",
          }),
        );
      }
    }
  }
  return rows;
}

function markKey(sourceType, sourceId, part) {
  return `${sourceType}:${sourceId}:${part}`;
}

// Opening balance of the party record, signed so receivable is positive.
function partyOpening(party, side) {
  if (side === "customer") return party.openingBalance ?? 0;
  return -(party.vendorOpeningBalance ?? 0);
}

function assertSide(party, side) {
  if (!party) throw new Error("That party is no longer on the list.");
  if (party.isWalkIn) throw new Error("The walk-in customer has no ledger.");
  if (side === "customer" && party.type === "vendor") throw new Error("This party is not a customer.");
  if (side === "vendor" && party.type === "customer") throw new Error("This party is not a vendor.");
  return party;
}

function requireSide(side) {
  if (side !== "customer" && side !== "vendor") throw new Error("Choose customer or vendor.");
  return side;
}

function loadRows(party, side) {
  const payments = all("payments");
  const accounts = all("bankAccounts");
  if (side === "customer") {
    const invoices = all("invoices").filter((invoice) => invoice.customerId === party._id);
    const returns = all("salesReturns").filter((row) => row.customerId === party._id);
    return customerRows(invoices, payments, returns, accounts, party._id);
  }
  const purchases = all("purchases").filter((purchase) => purchase.vendorId === party._id);
  const returns = all("purchaseReturns").filter((row) => row.vendorId === party._id);
  return vendorRows(purchases, payments, returns, accounts, party._id);
}

export const queries = {
  "partyLedger:statement"(args) {
    const side = requireSide(args.side);
    const from = Number(args.from);
    const to = Number(args.to);
    if (!Number.isFinite(from) || !Number.isFinite(to)) throw new Error("Choose a date range.");
    const party = assertSide(get("parties", args.partyId), side);
    const drafts = loadRows(party, side);
    drafts.sort(
      (a, b) =>
        a.date - b.date ||
        a.created - b.created ||
        a.rank - b.rank ||
        markKey(a.sourceType, a.sourceId, a.part).localeCompare(markKey(b.sourceType, b.sourceId, b.part)),
    );

    let balance = roundMoney(partyOpening(party, side));
    let openingBalance = balance;
    let debit = 0;
    let credit = 0;
    const rows = [];
    for (const row of drafts) {
      if (row.date >= to) break;
      balance = roundMoney(balance + row.debit - row.credit);
      if (row.date < from) {
        openingBalance = balance;
        continue;
      }
      debit += row.debit;
      credit += row.credit;
      rows.push({
        key: markKey(row.sourceType, row.sourceId, row.part),
        date: row.date,
        type: row.type,
        voucher: row.voucher,
        sourceType: row.sourceType,
        sourceId: row.sourceId,
        part: row.part,
        account: row.account,
        debit: row.debit,
        credit: row.credit,
        balance,
        narration: row.narration,
      });
    }
    return {
      party: {
        id: party._id,
        name: party.name,
        code: party.code,
        type: party.type,
        phone: party.phone ?? "",
        address: party.address ?? "",
        // The opening balance saved on the party for this side (receivable positive).
        opening: roundMoney(partyOpening(party, side)),
      },
      side,
      from,
      to,
      openingBalance,
      rows,
      totals: { debit: roundMoney(debit), credit: roundMoney(credit) },
      closingBalance: rows.length > 0 ? balance : openingBalance,
    };
  },
  // Parties for the ledger picker, with their balance for all dates (receivable positive).
  "partyLedger:parties"(args) {
    const side = requireSide(args.side);
    const open = new Map();
    const add = (id, amount) => open.set(id, (open.get(id) ?? 0) + amount);
    if (side === "customer") {
      for (const invoice of all("invoices")) add(invoice.customerId, invoice.total - invoice.amountPaid);
      for (const row of all("salesReturns")) add(row.customerId, -returnCredit("customer", [row]));
    } else {
      for (const purchase of all("purchases")) add(purchase.vendorId, -(purchase.total - purchase.amountPaid));
      for (const row of all("purchaseReturns")) add(row.vendorId, returnCredit("vendor", [row]));
    }
    return all("parties")
      .filter((party) => !party.isWalkIn)
      .filter((party) => (side === "customer" ? party.type !== "vendor" : party.type !== "customer"))
      .map((party) => ({
        id: party._id,
        name: party.name,
        code: party.code,
        type: party.type,
        phone: party.phone ?? "",
        isActive: party.isActive,
        balance: roundMoney(partyOpening(party, side) + (open.get(party._id) ?? 0)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
};

export const mutations = {
  // Opening balance for one side of a party: what was owed before the party's first record here.
  // "receivable" means the party owed the shop; "payable" means the shop owed the party.
  "partyLedger:setOpeningBalance"(args) {
    const side = requireSide(args.side);
    const party = assertSide(get("parties", args.partyId), side);
    const number = Number(args.amount);
    if (!Number.isFinite(number) || number < 0) throw new Error("Amount must be zero or more.");
    if (args.direction !== "receivable" && args.direction !== "payable") throw new Error("Choose who owes whom.");
    const amount = Math.round(number * 100) / 100;
    if (side === "customer") {
      patch("parties", party._id, { openingBalance: args.direction === "receivable" ? amount : -amount });
    } else {
      patch("parties", party._id, { vendorOpeningBalance: args.direction === "payable" ? amount : -amount });
    }
    enqueue("partyLedger:setOpeningBalance", { partyId: party._id, side, amount, direction: args.direction }, party._id);
    return null;
  },
};
