import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { detailLines, itemLabel, linesOf, money, nextCode, positive, readBankAmount, returnCredit, roundQty } from "./shared.mjs";

function returnableProducts(customerId, invoiceId) {
  const sold = new Map();
  const billQty = new Map();
  for (const invoice of all("invoices").filter((row) => row.customerId === customerId)) {
    for (const line of linesOf("invoiceLines", "invoiceId", invoice._id)) {
      const product = get("products", line.productId);
      const current = sold.get(line.productId) ?? {
        productId: line.productId,
        name: product?.name ?? "Removed product",
        sku: product?.sku ?? "",
        qty: 0,
        rate: line.rate,
        date: invoice.date,
      };
      current.qty += line.qty;
      if (invoice.date >= current.date) {
        current.rate = line.rate;
        current.date = invoice.date;
      }
      sold.set(line.productId, current);
      if (invoiceId && invoice._id === invoiceId) billQty.set(line.productId, (billQty.get(line.productId) ?? 0) + line.qty);
    }
  }
  const returned = new Map();
  const returnedOnInvoice = new Map();
  for (const row of all("salesReturns").filter((item) => item.customerId === customerId)) {
    for (const line of linesOf("salesReturnLines", "salesReturnId", row._id)) {
      returned.set(line.productId, (returned.get(line.productId) ?? 0) + line.qty);
      if (invoiceId && row.invoiceId === invoiceId) {
        returnedOnInvoice.set(line.productId, (returnedOnInvoice.get(line.productId) ?? 0) + line.qty);
      }
    }
  }
  const products = [];
  for (const entry of sold.values()) {
    const customerLeft = entry.qty - (returned.get(entry.productId) ?? 0);
    let available = customerLeft;
    if (invoiceId) {
      const onBill = (billQty.get(entry.productId) ?? 0) - (returnedOnInvoice.get(entry.productId) ?? 0);
      available = Math.min(customerLeft, onBill);
    }
    if (available > 0.0005) {
      products.push({
        productId: entry.productId,
        name: entry.name,
        sku: entry.sku,
        available: roundQty(available),
        rate: entry.rate,
      });
    }
  }
  products.sort((a, b) => a.name.localeCompare(b.name));
  return products;
}

function customerBalance(customerId) {
  const party = get("parties", customerId);
  const owed = all("invoices")
    .filter((invoice) => invoice.customerId === customerId)
    .reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
  const returned = returnCredit(
    "customer",
    all("salesReturns").filter((row) => row.customerId === customerId),
  );
  return Math.round(((party?.openingBalance ?? 0) + owed - returned) * 100) / 100;
}

export const queries = {
  "salesReturns:list"() {
    return all("salesReturns")
      .map((row) => {
        const lines = detailLines(linesOf("salesReturnLines", "salesReturnId", row._id));
        return {
          _id: row._id,
          number: row.number,
          date: row.date,
          total: row.total,
          refundMethod: (row.bankAmount ?? 0) > 0 ? "split" : (row.refundMethod ?? ""),
          bankAmount: row.bankAmount ?? 0,
          notes: row.notes ?? "",
          customerName: get("parties", row.customerId)?.name ?? "Unknown",
          invoiceNumber: row.invoiceId ? (get("invoices", row.invoiceId)?.number ?? "") : "",
          items: itemLabel(lines.map((line) => line.name)),
          lines,
        };
      })
      .sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
  },
  "salesReturns:context"(args) {
    const number = args.invoiceNumber?.trim();
    let customerId = args.customerId;
    let invoice = null;
    if (number) {
      const match = all("invoices").find((row) => row.number.toLowerCase() === number.toLowerCase());
      if (!match) return { missing: true, customer: null, invoice: null, products: [] };
      customerId = match.customerId;
      invoice = { id: match._id, number: match.number };
    }
    if (!customerId) return { missing: false, customer: null, invoice: null, products: [] };
    const party = get("parties", customerId);
    if (!party) return { missing: true, customer: null, invoice: null, products: [] };
    return {
      missing: false,
      customer: { id: party._id, name: party.name, balance: customerBalance(customerId) },
      invoice,
      products: returnableProducts(customerId, invoice?.id),
    };
  },
};

export const mutations = {
  "salesReturns:create"(args) {
    const party = get("parties", args.customerId);
    if (!party || party.type === "vendor") throw new Error("Choose a customer.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (!args.lines?.length) throw new Error("Add at least one product.");
    const allowed = returnableProducts(args.customerId, args.invoiceId);
    const reasons = ["Damaged", "Wrong item", "Changed mind", "Other"];
    let total = 0;
    const prepared = [];
    const seen = new Set();
    for (const line of args.lines) {
      if (seen.has(line.productId)) throw new Error("Each product can only be added once.");
      seen.add(line.productId);
      const reason = line.reason?.trim();
      if (!reasons.includes(reason)) throw new Error("Choose a reason.");
      const match = allowed.find((product) => product.productId === line.productId);
      if (!match) throw new Error("That product was not sold to this customer.");
      const qty = positive(line.qty, "Quantity");
      if (qty - match.available > 0.0005) throw new Error(`${match.name} only has ${match.available} that can be returned.`);
      const product = get("products", line.productId);
      const rate = money(line.rate, "Amount");
      const lineTotal = Math.round(qty * rate * 100) / 100;
      prepared.push({ product, qty, rate, lineTotal, reason });
      total = Math.round((total + lineTotal) * 100) / 100;
    }
    // Split refund (cash + bank): saved as "cash" with bankAmount paid through bankName.
    const bankAmount = readBankAmount(args.refundMethod, args.bankAmount, total);
    const id = insert("salesReturns", {
      number: nextCode(all("salesReturns"), "number", /^SR-(\d+)$/, "SR-"),
      customerId: args.customerId,
      invoiceId: args.invoiceId,
      date: args.date,
      total,
      refundMethod: args.refundMethod,
      bankName:
        args.refundMethod === "transfer" || args.refundMethod === "bank" || bankAmount > 0
          ? args.bankName?.trim() || undefined
          : undefined,
      bankAmount: bankAmount > 0 ? bankAmount : undefined,
      notes: args.notes?.trim() || undefined,
    });
    for (const line of prepared) {
      insert("salesReturnLines", {
        salesReturnId: id,
        productId: line.product._id,
        qty: line.qty,
        rate: line.rate,
        unitCost: line.product.averageCost,
        lineTotal: line.lineTotal,
        reason: line.reason,
      }, { dirty: 0 });
      patch("products", line.product._id, { qtyOnHand: roundQty(line.product.qtyOnHand + line.qty) });
      insert("stockMovements", {
        productId: line.product._id,
        date: args.date,
        qtyDelta: line.qty,
        unitCost: line.product.averageCost,
        reason: "sales_return",
        sourceId: id,
      }, { dirty: 0 });
    }
    enqueue("salesReturns:create", args, id, prepared.map((line) => line.product._id));
    return id;
  },
  "salesReturns:remove"(args) {
    const row = get("salesReturns", args.id);
    if (!row) return null;
    const touched = [];
    for (const line of linesOf("salesReturnLines", "salesReturnId", row._id)) {
      const product = get("products", line.productId);
      if (!product) throw new Error("A product from this return is no longer on the list.");
      if (product.qtyOnHand + 0.0005 < line.qty) throw new Error(`${product.name} does not have enough stock to undo this return.`);
      patch("products", product._id, { qtyOnHand: roundQty(product.qtyOnHand - line.qty) });
      touched.push(product._id);
      remove("salesReturnLines", line._id);
    }
    for (const movement of all("stockMovements")) {
      if (movement.sourceId === row._id) remove("stockMovements", movement._id);
    }
    remove("salesReturns", row._id);
    enqueue("salesReturns:remove", args, null, touched);
    return null;
  },
};
