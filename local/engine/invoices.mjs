import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { walkInParty } from "./parties.mjs";
import {
  returnCredit,
  bankOptions,
  detailLines,
  itemLabel,
  linesOf,
  money,
  nextCode,
  positive,
  readBankAmount,
  resolveBankAccount,
  roundQty,
  splitAcross,
  statusFor,
} from "./shared.mjs";

function sellLines(invoiceId, date, lines) {
  if (!lines?.length) throw new Error("Add at least one product.");
  if (lines.length > 100) throw new Error("An invoice can have up to 100 products.");
  const seen = new Set();
  let total = 0;
  const touched = [];
  for (const line of lines) {
    if (seen.has(line.productId)) throw new Error("Each product can only be added once.");
    seen.add(line.productId);
    const product = get("products", line.productId);
    if (!product) throw new Error("A product is no longer on the list.");
    const qty = positive(line.qty, "Quantity");
    if (product.qtyOnHand + 0.0005 < qty) throw new Error(`${product.name} only has ${product.qtyOnHand} in stock.`);
    const rate = money(line.rate, "Amount");
    const gross = Math.round(qty * rate * 100) / 100;
    const discount = money(line.discount ?? 0, "Amount");
    if (discount - gross > 0.001) throw new Error(`${product.name} discount is larger than the line.`);
    const lineTotal = Math.round((gross - discount) * 100) / 100;
    patch("products", product._id, { qtyOnHand: roundQty(product.qtyOnHand - qty) });
    touched.push(product._id);
    insert("invoiceLines", {
      invoiceId,
      productId: product._id,
      qty,
      rate,
      unitCost: product.averageCost,
      lineTotal,
      discount,
      description: line.description?.trim() || undefined,
    }, { dirty: 0 });
    insert("stockMovements", {
      productId: product._id,
      date,
      qtyDelta: -qty,
      unitCost: product.averageCost,
      reason: "sale",
      sourceId: invoiceId,
    }, { dirty: 0 });
    total = Math.round((total + lineTotal) * 100) / 100;
  }
  return { total, touched };
}

function restoreInvoice(invoiceId) {
  const touched = [];
  for (const line of linesOf("invoiceLines", "invoiceId", invoiceId)) {
    const product = get("products", line.productId);
    if (product) {
      patch("products", product._id, { qtyOnHand: roundQty(product.qtyOnHand + line.qty) });
      touched.push(product._id);
    }
    remove("invoiceLines", line._id);
  }
  for (const movement of all("stockMovements")) {
    if (movement.sourceId === invoiceId) remove("stockMovements", movement._id);
  }
  return touched;
}

function billTotal(subtotal, otherCharges, discount, mode) {
  const charges = money(otherCharges, "Amount");
  let off = 0;
  if (mode === "percent") {
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
      throw new Error("Percent discount must be between 0 and 100.");
    }
    off = Math.round(subtotal * (discount / 100) * 100) / 100;
  } else {
    off = money(discount, "Amount");
  }
  const total = Math.round((subtotal + charges - off) * 100) / 100;
  if (total < -0.001) throw new Error("Discount is larger than the bill.");
  return Math.max(0, total);
}

function customerForInvoice(walkIn, customerId) {
  if (walkIn) return walkInParty();
  if (!customerId) throw new Error("Choose a customer.");
  const party = get("parties", customerId);
  if (!party || party.type === "vendor") throw new Error("Choose a customer.");
  return party;
}

// How a later payment on an invoice was made. Without a method the invoice's own method applies.
function paidWith(args) {
  const method = args.method;
  if (method === undefined) return {};
  if (!["cash", "bank", "transfer"].includes(method)) throw new Error("Choose a payment method.");
  return { method, bankName: method === "cash" ? undefined : args.bankName?.trim() || undefined };
}

export const queries = {
  // A customer's unpaid invoices, oldest first, for taking a receipt against them.
  "invoices:openInvoices"(args) {
    const party = get("parties", args.customerId);
    if (!party || party.type === "vendor" || party.isWalkIn) return null;
    const invoices = all("invoices").filter((invoice) => invoice.customerId === party._id);
    const owed = invoices.reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
    const returned = returnCredit("customer", all("salesReturns").filter((row) => row.customerId === party._id));
    return {
      name: party.name,
      balance: Math.round(((party.openingBalance ?? 0) + owed - returned) * 100) / 100,
      invoices: invoices
        .map((invoice) => ({
          id: invoice._id,
          number: invoice.number,
          date: invoice.date,
          total: invoice.total,
          open: Math.round((invoice.total - invoice.amountPaid) * 100) / 100,
        }))
        .filter((invoice) => invoice.open > 0.001)
        .sort((a, b) => a.date - b.date || a.number.localeCompare(b.number)),
    };
  },
  "invoices:suggestNumber"() {
    return nextCode(all("invoices"), "number", /^INV-(\d+)$/, "INV-");
  },
  "invoices:get"(args) {
    const invoice = get("invoices", args.id);
    if (!invoice) return null;
    const customer = get("parties", invoice.customerId);
    return {
      ...invoice,
      customerIsWalkIn: customer?.isWalkIn ?? false,
      lines: linesOf("invoiceLines", "invoiceId", invoice._id).map((line) => {
        const product = get("products", line.productId);
        return {
          productId: line.productId,
          qty: line.qty,
          rate: line.rate,
          lineTotal: line.lineTotal,
          description: line.description ?? "",
          discount: line.discount ?? 0,
          name: product?.name ?? "Removed product",
          sku: product?.sku ?? "",
        };
      }),
    };
  },
  "invoices:balance"(args) {
    const party = get("parties", args.customerId);
    if (!party || party.type === "vendor" || party.isWalkIn) return 0;
    const owed = all("invoices")
      .filter((invoice) => invoice.customerId === args.customerId && invoice._id !== args.exceptInvoiceId)
      .reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
    const returned = returnCredit(
      "customer",
      all("salesReturns").filter((row) => row.customerId === args.customerId),
    );
    return Math.round((party.openingBalance + owed - returned) * 100) / 100;
  },
  "invoices:bankOptions"() {
    return bankOptions();
  },
  "invoices:ledger"() {
    const invoices = all("invoices");
    const payments = all("payments");
    const returns = all("salesReturns");
    const incoming = payments.filter((payment) => payment.direction === "in" && payment.note !== "POS sale");
    const rows = [
      ...invoices.map((invoice) => {
        const lines = detailLines(linesOf("invoiceLines", "invoiceId", invoice._id));
        return {
          id: invoice._id,
          kind: "invoice",
          number: invoice.number,
          date: invoice.date,
          createdAt: invoice._creationTime ?? 0,
          source: invoice.source,
          priceList: invoice.priceList ?? "retail",
          customerName: get("parties", invoice.customerId)?.name ?? "Unknown",
          items: itemLabel(lines.map((line) => line.name)),
          amount: invoice.total,
          status: invoice.status === "paid" ? "paid" : "unpaid",
          due: Math.max(0, Math.round((invoice.total - invoice.amountPaid) * 100) / 100),
          lines,
          refundMethod: "",
          notes: "",
          invoiceNumber: "",
          note: "",
        };
      }),
      ...incoming.map((payment) => ({
        id: payment._id,
        kind: "payment",
        number: payment.number ?? "Payment",
        date: payment.date,
        createdAt: payment._creationTime ?? 0,
        source: undefined,
        priceList: undefined,
        customerName: get("parties", payment.partyId)?.name ?? "Unknown",
        items: "—",
        amount: payment.amount,
        status: "paid",
        due: 0,
        lines: [],
        refundMethod: "",
        notes: "",
        invoiceNumber: payment.invoiceId ? (get("invoices", payment.invoiceId)?.number ?? "") : "",
        note: payment.note ?? "",
      })),
      ...returns.map((row) => {
        const lines = detailLines(linesOf("salesReturnLines", "salesReturnId", row._id));
        return {
          id: row._id,
          kind: "return",
          number: row.number,
          date: row.date,
          createdAt: row._creationTime ?? 0,
          source: undefined,
          priceList: undefined,
          customerName: get("parties", row.customerId)?.name ?? "Unknown",
          items: itemLabel(lines.map((line) => line.name)),
          amount: row.total,
          status: "none",
          due: 0,
          lines,
          refundMethod: row.refundMethod ?? "",
          notes: row.notes ?? "",
          invoiceNumber: row.invoiceId ? (get("invoices", row.invoiceId)?.number ?? "") : "",
          note: "",
        };
      }),
    ].sort((a, b) => (b.createdAt || b.date) - (a.createdAt || a.date) || b.date - a.date);
    const itemsSold = all("invoiceLines").reduce((sum, line) => sum + line.qty, 0);
    return {
      rows,
      summary: {
        invoiceCount: invoices.length,
        sales: Math.round(invoices.reduce((sum, invoice) => sum + invoice.total, 0) * 100) / 100,
        payments: Math.round(incoming.reduce((sum, payment) => sum + payment.amount, 0) * 100) / 100,
        returns: Math.round(returns.reduce((sum, row) => sum + row.total, 0) * 100) / 100,
        itemsSold: roundQty(itemsSold),
      },
    };
  },
};

export const mutations = {
  "invoices:create"(args) {
    const customer = customerForInvoice(args.walkIn, args.customerId);
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    const number = args.number?.trim();
    if (!number) throw new Error("Enter an invoice number.");
    if (all("invoices").some((invoice) => invoice.number.toLowerCase() === number.toLowerCase())) {
      throw new Error("Another invoice already uses this number.");
    }
    const source = args.source ?? "invoice";
    // Split payment: bankPaid went into bankAccount and the rest of the payment was cash.
    const bankPaid =
      args.bankPaid === undefined || money(args.bankPaid, "Bank amount") === 0
        ? undefined
        : money(args.bankPaid, "Bank amount");
    if (bankPaid !== undefined && args.paymentMethod !== "cash") {
      throw new Error("A split payment is saved as cash plus a bank amount.");
    }
    const bankAccount =
      bankPaid !== undefined
        ? resolveBankAccount("bank", args.bankAccount)
        : resolveBankAccount(args.paymentMethod, args.bankAccount);
    // With no bank account, the bank part of a split stays unassigned bank money.
    const id = insert("invoices", {
      number,
      customerId: customer._id,
      date: args.date,
      source,
      status: "unpaid",
      total: 0,
      amountPaid: 0,
      billingAddress: args.billingAddress?.trim() || undefined,
      paymentMethod: args.paymentMethod,
      bankAccount,
      priceList: args.priceList ?? "retail",
      otherCharges: money(args.otherCharges, "Amount"),
      discount: args.discountMode === "percent" ? args.discount : money(args.discount, "Amount"),
      discountMode: args.discountMode,
      cashReceived: args.cashReceived === undefined ? undefined : money(args.cashReceived, "Amount"),
      bankPaid,
      notes: args.notes?.trim() || undefined,
      invoiceMessage: args.invoiceMessage?.trim() || undefined,
    });
    const { total: subtotal, touched } = sellLines(id, args.date, args.lines);
    const total = billTotal(subtotal, args.otherCharges, args.discount, args.discountMode);
    const bank = bankPaid ?? 0;
    if (bank - total > 0.001) throw new Error("Bank amount is more than this bill.");
    if (source === "pos") {
      // POS: cash received below what is left after the bank amount leaves the rest owing on the invoice.
      const received = args.cashReceived === undefined ? undefined : money(args.cashReceived, "Amount");
      const rest = Math.round((total - bank) * 100) / 100;
      const cash = received === undefined ? rest : Math.min(rest, received);
      const paid = Math.round((bank + cash) * 100) / 100;
      patch("invoices", id, { total, amountPaid: paid, status: paid + 0.001 < total ? "unpaid" : "paid" });
    } else {
      const paid = args.amountPaid === undefined ? 0 : money(args.amountPaid, "Amount");
      if (paid - total > 0.001) throw new Error("Paid amount is more than this bill.");
      if (bank - paid > 0.001) throw new Error("Bank amount is more than the paid amount.");
      patch("invoices", id, { total, amountPaid: paid, status: statusFor(total, paid) });
      if (bankPaid !== undefined) {
        // Split: one payment per channel so the Cash and Bank books each get their part.
        insert("payments", {
          number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
          partyId: customer._id,
          direction: "in",
          amount: bank,
          date: args.date,
          invoiceId: id,
          method: "bank",
          note: "Invoice payment (bank)",
        }, { dirty: 0 });
        const cash = Math.round((paid - bank) * 100) / 100;
        if (cash > 0) {
          insert("payments", {
            number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
            partyId: customer._id,
            direction: "in",
            amount: cash,
            date: args.date,
            invoiceId: id,
            method: "cash",
            note: "Invoice payment (cash)",
          }, { dirty: 0 });
        }
      } else if (paid > 0) {
        insert("payments", {
          number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
          partyId: customer._id,
          direction: "in",
          amount: paid,
          date: args.date,
          invoiceId: id,
          note: "Invoice payment",
        }, { dirty: 0 });
      }
    }
    enqueue("invoices:create", { ...args, bankAccount }, id, touched);
    return id;
  },
  "invoices:update"(args) {
    const invoice = get("invoices", args.id);
    if (!invoice) throw new Error("That invoice is no longer on the list.");
    const customer = customerForInvoice(args.walkIn, args.customerId);
    const number = args.number?.trim();
    if (!number) throw new Error("Enter an invoice number.");
    if (all("invoices").some((row) => row._id !== args.id && row.number.toLowerCase() === number.toLowerCase())) {
      throw new Error("Another invoice already uses this number.");
    }
    // A split payment keeps its bank account: the amounts paid can't be changed here.
    const split = (invoice.bankPaid ?? 0) > 0;
    const bankAccount = split
      ? (resolveBankAccount("bank", args.bankAccount, invoice.bankAccount) ?? invoice.bankAccount)
      : resolveBankAccount(args.paymentMethod, args.bankAccount, invoice.bankAccount);
    const restored = restoreInvoice(args.id);
    const { total: subtotal, touched } = sellLines(args.id, args.date, args.lines);
    const total = billTotal(subtotal, args.otherCharges, args.discount, args.discountMode);
    if (invoice.amountPaid - total > 0.001) throw new Error("Payments on this invoice are more than the new total.");
    patch("invoices", args.id, {
      number,
      customerId: customer._id,
      date: args.date,
      total,
      status: statusFor(total, invoice.amountPaid),
      billingAddress: args.billingAddress?.trim() || undefined,
      paymentMethod: split ? "cash" : args.paymentMethod,
      bankAccount,
      priceList: args.priceList ?? "retail",
      otherCharges: money(args.otherCharges, "Amount"),
      discount: args.discountMode === "percent" ? args.discount : money(args.discount, "Amount"),
      discountMode: args.discountMode,
      notes: args.notes?.trim() || undefined,
      invoiceMessage: args.invoiceMessage?.trim() || undefined,
    });
    enqueue("invoices:update", { ...args, bankAccount }, args.id, [...restored, ...touched]);
    return null;
  },
  "invoices:markPaid"(args) {
    const invoice = get("invoices", args.id);
    if (!invoice) throw new Error("That invoice is no longer on the list.");
    const remaining = Math.round((invoice.total - invoice.amountPaid) * 100) / 100;
    if (invoice.status === "paid" || remaining <= 0) throw new Error("This invoice is already paid.");
    const pay = (amount, how) => {
      if (!(amount > 0)) return;
      insert("payments", {
        number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
        partyId: invoice.customerId,
        direction: "in",
        amount,
        date: Date.now(),
        invoiceId: invoice._id,
        note: "Marked as paid",
        ...how,
      }, { dirty: 0 });
    };
    // Split (cash + bank): the bank part into the named bank, the rest in cash.
    const bank = readBankAmount(args.method ?? "", args.bankAmount, remaining);
    if (bank > 0) {
      pay(bank, { method: "bank", bankName: args.bankName?.trim() || undefined });
      pay(Math.round((remaining - bank) * 100) / 100, { method: "cash" });
    } else {
      pay(remaining, paidWith(args));
    }
    patch("invoices", invoice._id, { status: "paid", amountPaid: invoice.total });
    enqueue("invoices:markPaid", args, args.id);
    return null;
  },
  "invoices:remove"(args) {
    const invoice = get("invoices", args.id);
    if (!invoice) return null;
    if (all("salesReturns").some((row) => row.invoiceId === invoice._id)) {
      throw new Error("This invoice has a sales return, so it stays on the list.");
    }
    const touched = restoreInvoice(invoice._id);
    for (const payment of all("payments").filter((row) => row.invoiceId === invoice._id)) remove("payments", payment._id);
    remove("invoices", invoice._id);
    enqueue("invoices:remove", args, null, touched);
    return null;
  },
  // Money received from a customer, split across their unpaid invoices. Each part is its own payment.
  "invoices:receivePayment"(args) {
    const customer = get("parties", args.customerId);
    if (!customer || customer.type === "vendor" || customer.isWalkIn) throw new Error("Choose a customer.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (!args.lines?.length) throw new Error("Choose an invoice to receive against.");
    if (!["cash", "bank", "transfer"].includes(args.method)) throw new Error("Choose a payment method.");
    const amounts = args.lines.map((line) => Math.round(Number(line.amount) * 100) / 100);
    const total = amounts.reduce((sum, amount) => sum + (Number.isFinite(amount) ? amount : 0), 0);
    // Split (cash + bank): the bank amount pays the first invoices, the rest is cash.
    const bank = readBankAmount(args.method, args.bankAmount, total);
    const parts = splitAcross(amounts, bank);
    const bankName = args.bankName?.trim() || undefined;
    for (const [index, line] of args.lines.entries()) {
      const amount = Number(line.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
      const invoice = get("invoices", line.invoiceId);
      if (!invoice || invoice.customerId !== customer._id) throw new Error("That invoice is not for this customer.");
      const open = Math.round((invoice.total - invoice.amountPaid) * 100) / 100;
      if (amount - open > 0.001) throw new Error(`${invoice.number} only has ${open} left to pay.`);
      const amountPaid = Math.round((invoice.amountPaid + amount) * 100) / 100;
      patch("invoices", invoice._id, { amountPaid, status: statusFor(invoice.total, amountPaid) });
      const pay = (part, method, partBank) => {
        if (!(part > 0)) return;
        insert("payments", {
          number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
          partyId: customer._id,
          direction: "in",
          amount: part,
          date: args.date,
          invoiceId: invoice._id,
          note: args.note?.trim() || undefined,
          method,
          reference: args.reference?.trim() || undefined,
          bankName: partBank,
        }, { dirty: 0 });
      };
      if (bank > 0) {
        pay(parts[index].bank, "bank", bankName);
        pay(parts[index].cash, "cash", undefined);
      } else {
        pay(Math.round(amount * 100) / 100, args.method, args.method === "cash" ? undefined : bankName);
      }
    }
    enqueue("invoices:receivePayment", args, null);
    return null;
  },
  "invoices:removePayment"(args) {
    const payment = get("payments", args.id);
    if (!payment) return null;
    if (payment.invoiceId) {
      const invoice = get("invoices", payment.invoiceId);
      if (invoice) {
        const amountPaid = Math.max(0, Math.round((invoice.amountPaid - payment.amount) * 100) / 100);
        patch("invoices", invoice._id, { amountPaid, status: statusFor(invoice.total, amountPaid) });
      }
    }
    remove("payments", payment._id);
    enqueue("invoices:removePayment", args, null);
    return null;
  },
};
