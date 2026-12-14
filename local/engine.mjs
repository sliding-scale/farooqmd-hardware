import { deleteSessions, hashPassword, normalizeEmail } from "./auth.mjs";
import { all, enqueue, get, holdProducts, insert, patch, readFile, remove, saveFile } from "./db.mjs";

function money(value, label = "Amount") {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be zero or more.`);
  return Math.round(number * 100) / 100;
}

function roundQty(value) {
  return Math.round(value * 1000) / 1000;
}

function quantity(value, label = "Quantity") {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) throw new Error(`${label} must be zero or more.`);
  return number;
}

function positive(value, label) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) throw new Error(`${label} must be more than zero.`);
  return Math.round(number * 1000) / 1000;
}

function nextCode(rows, field, pattern, prefix, width = 4) {
  let max = 0;
  for (const row of rows) {
    const match = pattern.exec(row[field] ?? "");
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(width, "0")}`;
}

function statusFor(total, paid) {
  const due = Math.round((total - paid) * 100) / 100;
  if (due <= 0) return "paid";
  if (paid > 0) return "partial";
  return "unpaid";
}

function itemLabel(names) {
  if (names.length === 0) return "—";
  if (names.length === 1) return names[0] ?? "—";
  return `${names[0]} +${names.length - 1}`;
}

function linesOf(table, key, id) {
  return all(table).filter((row) => row[key] === id);
}

function walkInParty() {
  const existing = all("parties").find((party) => party.isWalkIn);
  if (existing) return existing;
  const id = insert("parties", {
    code: nextCode(all("parties"), "code", /^P-(\d+)$/, "P-"),
    name: "Walk-in customer",
    type: "customer",
    openingBalance: 0,
    isWalkIn: true,
    isActive: true,
  });
  return get("parties", id);
}

function unitIdFor(name) {
  const trimmed = name?.trim();
  if (!trimmed) return undefined;
  const units = ["Piece", "Box", "Kg", "Meter"];
  if (!units.includes(trimmed)) throw new Error("Choose a unit.");
  const existing = all("units").find((unit) => unit.name === trimmed);
  if (existing) return existing._id;
  return insert("units", { name: trimmed }, { dirty: 0 });
}

function suggestSku() {
  return nextCode(all("products"), "sku", /^P(\d+)$/i, "P");
}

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

function receiveLines(purchaseId, date, lines) {
  const touched = [];
  for (const line of lines) {
    const product = get("products", line.productId);
    if (!product) throw new Error("Choose a product that is still on the list.");
    const nextQty = roundQty(product.qtyOnHand + line.qty);
    const averageCost =
      nextQty <= 0.0005
        ? line.cost
        : Math.round(((product.qtyOnHand * product.averageCost + line.qty * line.cost) / nextQty) * 10000) / 10000;
    patch("products", product._id, { qtyOnHand: nextQty, averageCost });
    touched.push(product._id);
    insert("stockMovements", {
      productId: product._id,
      date,
      qtyDelta: line.qty,
      unitCost: line.cost,
      reason: "purchase",
      sourceId: purchaseId,
    }, { dirty: 0 });
  }
  return touched;
}

function reverseReceipt(purchaseId) {
  const touched = [];
  for (const line of linesOf("purchaseLines", "purchaseId", purchaseId)) {
    const product = get("products", line.productId);
    if (!product) throw new Error("A product on this order is no longer on the list.");
    if (product.qtyOnHand + 0.0005 < line.qty) {
      throw new Error(`${product.name} no longer has the received quantity in stock.`);
    }
    const nextQty = roundQty(product.qtyOnHand - line.qty);
    const remaining = product.qtyOnHand * product.averageCost - line.qty * line.cost;
    const averageCost = nextQty <= 0.0005 ? 0 : Math.max(0, Math.round((remaining / nextQty) * 10000) / 10000);
    patch("products", product._id, { qtyOnHand: nextQty, averageCost });
    touched.push(product._id);
  }
  for (const movement of all("stockMovements")) {
    if (movement.sourceId === purchaseId && movement.reason === "purchase") remove("stockMovements", movement._id);
  }
  return touched;
}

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
  const returned = all("salesReturns")
    .filter((row) => row.customerId === customerId)
    .reduce((sum, row) => sum + row.total, 0);
  return Math.round(((party?.openingBalance ?? 0) + owed - returned) * 100) / 100;
}

function detailLines(rows) {
  return rows.map((row) => {
    const product = get("products", row.productId);
    return {
      name: product?.name ?? "Removed product",
      sku: product?.sku ?? "",
      qty: row.qty,
      rate: row.rate ?? row.cost,
      lineTotal: row.lineTotal,
      reason: row.reason ?? "",
    };
  });
}

export function query(name, args = {}) {
  switch (name) {
    case "products:list":
      return all("products").map((product) => ({
        ...product,
        imageUrl: product.imageUrl ?? (String(product.imageId ?? "").startsWith("file_") ? `http://127.0.0.1:4180/files/${product.imageId}` : null),
      }));
    case "products:suggestSku":
      return suggestSku();
    case "categories:list":
      return all("categories");
    case "brands:list":
      return all("brands");
    case "parties:list":
      return all("parties");
    case "expenseCategories:list":
      return all("expenseCategories");
    case "users:list":
      return all("users").map((user) => ({
        _id: user._id,
        _creationTime: user._creationTime,
        name: user.name,
        email: user.email ?? "",
        role: user.role,
      }));
    case "expenses:list":
      return all("expenses")
        .map((expense) => ({
          ...expense,
          categoryName: get("expenseCategories", expense.categoryId)?.name ?? "Removed category",
        }))
        .sort((a, b) => b.date - a.date);
    case "invoices:suggestNumber":
      return nextCode(all("invoices"), "number", /^INV-(\d+)$/, "INV-");
    case "invoices:get": {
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
    }
    case "invoices:balance": {
      const party = get("parties", args.customerId);
      if (!party || party.type === "vendor" || party.isWalkIn) return 0;
      const owed = all("invoices")
        .filter((invoice) => invoice.customerId === args.customerId && invoice._id !== args.exceptInvoiceId)
        .reduce((sum, invoice) => sum + (invoice.total - invoice.amountPaid), 0);
      const returned = all("salesReturns")
        .filter((row) => row.customerId === args.customerId)
        .reduce((sum, row) => sum + row.total, 0);
      return Math.round((party.openingBalance + owed - returned) * 100) / 100;
    }
    case "invoices:ledger": {
      const invoices = all("invoices");
      const payments = all("payments");
      const returns = all("salesReturns");
      const rows = [
        ...invoices.map((invoice) => {
          const lines = detailLines(linesOf("invoiceLines", "invoiceId", invoice._id));
          return {
            id: invoice._id,
            kind: "invoice",
            number: invoice.number,
            date: invoice.date,
            source: invoice.source,
            customerName: get("parties", invoice.customerId)?.name ?? "Unknown",
            items: itemLabel(lines.map((line) => line.name)),
            amount: invoice.total,
            status: invoice.status === "paid" ? "paid" : "unpaid",
            lines,
            refundMethod: "",
            notes: "",
            invoiceNumber: "",
            note: "",
          };
        }),
        ...payments.filter((payment) => payment.direction === "in").map((payment) => ({
          id: payment._id,
          kind: "payment",
          number: payment.number ?? "Payment",
          date: payment.date,
          customerName: get("parties", payment.partyId)?.name ?? "Unknown",
          items: "—",
          amount: payment.amount,
          status: "paid",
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
            customerName: get("parties", row.customerId)?.name ?? "Unknown",
            items: itemLabel(lines.map((line) => line.name)),
            amount: row.total,
            status: "none",
            lines,
            refundMethod: row.refundMethod ?? "",
            notes: row.notes ?? "",
            invoiceNumber: row.invoiceId ? (get("invoices", row.invoiceId)?.number ?? "") : "",
            note: "",
          };
        }),
      ].sort((a, b) => b.date - a.date || String(b.number).localeCompare(String(a.number)));
      const itemsSold = all("invoiceLines").reduce((sum, line) => sum + line.qty, 0);
      return {
        rows,
        summary: {
          invoiceCount: invoices.length,
          sales: Math.round(invoices.reduce((sum, invoice) => sum + invoice.total, 0) * 100) / 100,
          payments: Math.round(payments.filter((payment) => payment.direction === "in").reduce((sum, payment) => sum + payment.amount, 0) * 100) / 100,
          returns: Math.round(returns.reduce((sum, row) => sum + row.total, 0) * 100) / 100,
          itemsSold: roundQty(itemsSold),
        },
      };
    }
    case "purchases:list":
      return all("purchases")
        .map((purchase) => ({
          id: purchase._id,
          number: purchase.number,
          vendorName: get("parties", purchase.vendorId)?.name ?? "Vendor",
          date: purchase.date,
          orderStatus: purchase.orderStatus,
          paymentStatus: purchase.status === "paid" ? "paid" : "unpaid",
          total: purchase.total,
        }))
        .sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
    case "purchases:get": {
      const purchase = get("purchases", args.id);
      if (!purchase) return null;
      return {
        ...purchase,
        vendorName: get("parties", purchase.vendorId)?.name ?? "Vendor",
        lines: linesOf("purchaseLines", "purchaseId", purchase._id).map((line) => {
          const product = get("products", line.productId);
          return {
            productId: line.productId,
            name: product?.name ?? "Product",
            sku: product?.sku ?? "",
            description: line.description ?? "",
            qty: line.qty,
            cost: line.cost,
            lineTotal: line.lineTotal,
          };
        }),
      };
    }
    case "purchases:suggestNumber":
      return nextCode(all("purchases"), "number", /^PO-(\d+)$/, "PO-");
    case "purchases:payables": {
      const party = get("parties", args.vendorId);
      if (!party || party.type === "customer" || party.isWalkIn) return null;
      const owed = all("purchases")
        .filter((purchase) => purchase.vendorId === args.vendorId)
        .reduce((sum, purchase) => sum + (purchase.total - purchase.amountPaid), 0);
      const returned = all("purchaseReturns")
        .filter((row) => row.vendorId === args.vendorId)
        .reduce((sum, row) => sum + row.total, 0);
      return { name: party.name, balance: Math.round((party.openingBalance + owed - returned) * 100) / 100 };
    }
    case "vendorPayments:openBills": {
      const party = get("parties", args.vendorId);
      if (!party || party.type === "customer" || party.isWalkIn) return { name: "", balance: 0, bills: [] };
      const owed = all("purchases").filter((purchase) => purchase.vendorId === args.vendorId);
      const returned = all("purchaseReturns").filter((row) => row.vendorId === args.vendorId).reduce((sum, row) => sum + row.total, 0);
      const open = owed.reduce((sum, purchase) => sum + (purchase.total - purchase.amountPaid), 0);
      return {
        name: party.name,
        balance: Math.round((party.openingBalance + open - returned) * 100) / 100,
        bills: owed
          .map((purchase) => ({
            id: purchase._id,
            number: purchase.number,
            date: purchase.date,
            open: Math.round((purchase.total - purchase.amountPaid) * 100) / 100,
          }))
          .filter((bill) => bill.open > 0.001),
      };
    }
    case "vendorPayments:transactions": {
      const purchases = all("purchases");
      const parties = all("parties");
      const rows = all("payments")
        .filter((payment) => payment.direction === "out")
        .map((payment) => {
          const purchase = purchases.find((item) => item._id === payment.purchaseId);
          const party = parties.find((item) => item._id === payment.partyId);
          return {
            id: payment._id,
            number: payment.number ?? "",
            date: payment.date,
            vendorId: payment.partyId,
            vendorName: party?.name ?? "Vendor",
            billNumber: purchase?.number ?? "",
            method: payment.method ?? "cash",
            reference: payment.reference ?? "",
            bankName: payment.bankName ?? "",
            status: payment.clearanceStatus ?? "cleared",
            amount: payment.amount,
            note: payment.note ?? "",
          };
        })
        .sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
      const openBills = purchases
        .map((purchase) => ({
          id: purchase._id,
          vendorId: purchase.vendorId,
          number: purchase.number,
          date: purchase.date,
          open: Math.round((purchase.total - purchase.amountPaid) * 100) / 100,
        }))
        .filter((bill) => bill.open > 0.001);
      const vendors = parties
        .filter((party) => !party.isWalkIn && party.type !== "customer")
        .map((party) => ({ id: party._id, name: party.name }))
        .sort((a, b) => a.name.localeCompare(b.name));
      return { rows, openBills, vendors };
    }
    case "salesReturns:list":
      return all("salesReturns")
        .map((row) => {
          const lines = detailLines(linesOf("salesReturnLines", "salesReturnId", row._id));
          return {
            _id: row._id,
            number: row.number,
            date: row.date,
            total: row.total,
            refundMethod: row.refundMethod ?? "",
            notes: row.notes ?? "",
            customerName: get("parties", row.customerId)?.name ?? "Unknown",
            invoiceNumber: row.invoiceId ? (get("invoices", row.invoiceId)?.number ?? "") : "",
            items: itemLabel(lines.map((line) => line.name)),
            lines,
          };
        })
        .sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
    case "salesReturns:context": {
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
    }
    case "purchaseReturns:list":
      return all("purchaseReturns")
        .map((row) => {
          const lines = linesOf("purchaseReturnLines", "purchaseReturnId", row._id).map((line) => {
            const product = get("products", line.productId);
            return { name: product?.name ?? "Product", qty: line.qty, reason: line.reason ?? "" };
          });
          const qtyText = (value) => (Number.isInteger(value) ? String(value) : String(roundQty(value)));
          return {
            id: row._id,
            number: row.number,
            date: row.date,
            vendorName: get("parties", row.vendorId)?.name ?? "Vendor",
            items: lines.map((line) => `${line.name} x${qtyText(line.qty)}`).join(", ") || "—",
            total: row.total,
            refundMethod: row.refundMethod ?? "credit",
            notes: row.notes ?? "",
            lines,
          };
        })
        .sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
    case "adjustments:list":
      return all("stockAdjustments")
        .map((adjustment) => {
          const adjustmentLines = linesOf("stockAdjustmentLines", "adjustmentId", adjustment._id).map((line) => {
            const product = get("products", line.productId);
            return { ...line, productName: product?.name ?? "Removed product", sku: product?.sku ?? "" };
          });
          return {
            ...adjustment,
            lines: adjustmentLines,
            inQty: adjustmentLines.filter((line) => line.direction === "in").reduce((sum, line) => sum + line.qty, 0),
            outQty: adjustmentLines.filter((line) => line.direction === "out").reduce((sum, line) => sum + line.qty, 0),
          };
        })
        .sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
    case "dashboard:summary": {
      const invoices = all("invoices");
      const purchases = all("purchases");
      const products = all("products");
      const units = new Map(all("units").map((unit) => [unit._id, unit.name]));
      const inRange = (date, start, end) => date >= start && date < end;
      const todayInvoices = invoices.filter((invoice) => inRange(invoice.date, args.todayStart, args.todayEnd));
      const todayPurchases = purchases.filter((purchase) => inRange(purchase.date, args.todayStart, args.todayEnd));
      function profitBetween(start, end) {
        let revenue = 0;
        let cost = 0;
        for (const invoice of invoices) {
          if (!inRange(invoice.date, start, end)) continue;
          revenue += invoice.total;
          for (const line of linesOf("invoiceLines", "invoiceId", invoice._id)) cost += line.qty * line.unitCost;
        }
        let returned = 0;
        let returnedCost = 0;
        for (const row of all("salesReturns")) {
          if (!inRange(row.date, start, end)) continue;
          returned += row.total;
          for (const line of linesOf("salesReturnLines", "salesReturnId", row._id)) returnedCost += line.qty * line.unitCost;
        }
        let spent = 0;
        for (const expense of all("expenses")) {
          if (!inRange(expense.date, start, end)) continue;
          spent += expense.amount;
        }
        return Math.round((revenue - cost - (returned - returnedCost) - spent) * 100) / 100;
      }
      const lowStock = products
        .filter((product) => product.qtyOnHand <= product.reorderLevel)
        .map((product) => ({
          id: product._id,
          name: product.name,
          sku: product.sku,
          qty: product.qtyOnHand,
          unit: product.unitId ? (units.get(product.unitId) ?? "") : "",
          reorderLevel: product.reorderLevel,
          level: product.reorderLevel > 0 ? Math.max(0, Math.min(100, Math.round((product.qtyOnHand / product.reorderLevel) * 100))) : 0,
        }))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
      const recentInvoices = [...invoices]
        .sort((a, b) => b.date - a.date || b.number.localeCompare(a.number))
        .slice(0, 5)
        .map((invoice) => ({
          id: invoice._id,
          number: invoice.number,
          date: invoice.date,
          customer: get("parties", invoice.customerId)?.name ?? "Unknown",
          amount: invoice.total,
          status: invoice.status,
        }));
      return {
        todaySales: Math.round(todayInvoices.reduce((sum, invoice) => sum + invoice.total, 0) * 100) / 100,
        todayInvoiceCount: todayInvoices.length,
        todayUnpaidCount: todayInvoices.filter((invoice) => invoice.status !== "paid").length,
        todayPurchases: Math.round(todayPurchases.reduce((sum, purchase) => sum + purchase.total, 0) * 100) / 100,
        todayPurchaseCount: todayPurchases.length,
        stockValue: Math.round(products.reduce((sum, product) => sum + product.qtyOnHand * product.costPrice, 0) * 100) / 100,
        lowStockCount: lowStock.length,
        monthProfit: profitBetween(args.monthStart, args.monthEnd),
        previousMonthProfit: profitBetween(args.previousMonthStart, args.monthStart),
        recentInvoices,
        lowStock: lowStock.slice(0, 5),
      };
    }
    case "search:lookup": {
      const term = String(args.term ?? "").trim().toLowerCase();
      const limit = Math.min(Math.max(Number(args.limit) || 1, 1), 20);
      if (!term) return { parties: [], products: [], invoices: [], hasMore: false };
      const matches = (values) => values.some((value) => value?.toLowerCase().includes(term));
      const partyMatches = all("parties").filter((party) => matches([party.name, party.code, party.phone]));
      const productMatches = all("products").filter((product) => matches([product.name, product.sku, product.location]));
      const invoiceMatches = all("invoices").flatMap((invoice) => {
        const customer = get("parties", invoice.customerId);
        if (!matches([invoice.number, customer?.name])) return [];
        return [{ id: invoice._id, number: invoice.number, total: invoice.total, customerName: customer?.name ?? "Customer" }];
      });
      return {
        parties: partyMatches.slice(0, limit).map((party) => ({
          id: party._id,
          name: party.name,
          code: party.code,
          type: party.type,
          phone: party.phone ?? "",
        })),
        products: productMatches.slice(0, limit).map((product) => ({
          id: product._id,
          name: product.name,
          sku: product.sku,
          salePrice: product.salePrice,
        })),
        invoices: invoiceMatches.slice(0, limit),
        hasMore: partyMatches.length > limit || productMatches.length > limit || invoiceMatches.length > limit,
      };
    }
    default:
      throw new Error(`Unknown query ${name}`);
  }
}

function uniqueName(table, name, exceptId, message) {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Enter a name.");
  const taken = all(table).some((row) => row._id !== exceptId && row.name.toLowerCase() === trimmed.toLowerCase());
  if (taken) throw new Error(message);
  return trimmed;
}

function userRole(role) {
  if (role !== "admin" && role !== "worker") throw new Error("Choose admin or worker.");
  return role;
}

function demoteAdmins(exceptId) {
  for (const user of all("users")) {
    if (user._id === exceptId || user.role !== "admin") continue;
    patch("users", user._id, { role: "worker" });
  }
}

function userEmail(email, exceptId) {
  let trimmed;
  try {
    trimmed = normalizeEmail(email);
  } catch {
    throw new Error("Enter a valid email.");
  }
  const taken = all("users").some((user) => user._id !== exceptId && user.email?.toLowerCase() === trimmed);
  if (taken) throw new Error("A user with this email already exists.");
  return trimmed;
}

export function mutate(name, args) {
  switch (name) {
    case "products:generateUploadUrl":
      return "http://127.0.0.1:4180/upload";
    case "products:suggestSku":
      return suggestSku();
    case "products:create": {
      const productName = args.name?.trim();
      if (!productName) throw new Error("Enter a name.");
      if (!Number.isFinite(Number(args.packSize)) || Number(args.packSize) <= 0) throw new Error("Pack size must be more than zero.");
      const sku = suggestSku();
      const qty = quantity(args.qty, "Initial quantity");
      const costPrice = money(args.costPrice, "Cost price");
      const salePrice = money(args.salePrice, "Sell price");
      const id = insert("products", {
        name: productName,
        sku,
        categoryId: args.categoryId,
        brandId: args.brandId,
        unitId: unitIdFor(args.unit),
        packSize: Number(args.packSize),
        imageId: args.imageId,
        qtyOnHand: qty,
        costPrice,
        salePrice,
        averageCost: costPrice,
        reorderLevel: 0,
        isActive: true,
      });
      if (qty > 0) {
        insert("stockMovements", {
          productId: id,
          date: Date.now(),
          qtyDelta: qty,
          unitCost: costPrice,
          reason: "adjustment",
          sourceId: id,
          note: "Opening stock",
        }, { dirty: 0 });
      }
      enqueue("products:create", args, id, qty > 0 ? [id] : []);
      return id;
    }
    case "products:update": {
      const product = get("products", args.id);
      if (!product) throw new Error("That product is no longer on the list.");
      const productName = args.name?.trim();
      if (!productName) throw new Error("Enter a name.");
      const sku = args.sku?.trim();
      if (!sku) throw new Error("Enter a SKU.");
      if (all("products").some((row) => row._id !== args.id && row.sku.toLowerCase() === sku.toLowerCase())) {
        throw new Error("Another product already uses this SKU.");
      }
      const addStock = quantity(args.addStock, "Stock to add");
      const costPrice = money(args.costPrice, "Cost price");
      const salePrice = money(args.salePrice, "Sale price");
      const reorderLevel = quantity(args.reorderLevel, "Reorder level");
      const qtyOnHand = product.qtyOnHand + addStock;
      const averageCost = addStock > 0
        ? qtyOnHand === 0
          ? costPrice
          : (product.qtyOnHand * product.averageCost + addStock * costPrice) / qtyOnHand
        : product.averageCost;
      patch("products", args.id, {
        name: productName,
        sku,
        location: args.location?.trim() || undefined,
        categoryId: args.categoryId,
        brandId: args.brandId,
        costPrice,
        salePrice,
        reorderLevel,
        qtyOnHand,
        averageCost,
      });
      if (addStock > 0) {
        insert("stockMovements", {
          productId: args.id,
          date: Date.now(),
          qtyDelta: addStock,
          unitCost: costPrice,
          reason: "adjustment",
          sourceId: args.id,
          note: "Stock added from the product list",
        }, { dirty: 0 });
      }
      enqueue("products:update", args, args.id, addStock > 0 ? [args.id] : []);
      return null;
    }
    case "products:remove": {
      const product = get("products", args.id);
      if (!product) return null;
      const used = ["invoiceLines", "purchaseLines", "salesReturnLines", "purchaseReturnLines"].some((table) =>
        all(table).some((line) => line.productId === args.id),
      );
      if (used) throw new Error("This product is on a sale or purchase, so it stays on the list.");
      if (all("stockAdjustmentLines").some((line) => line.productId === args.id)) {
        throw new Error("This product is on a stock adjustment, so it stays on the list.");
      }
      for (const movement of all("stockMovements").filter((row) => row.productId === args.id)) remove("stockMovements", movement._id);
      remove("products", args.id);
      enqueue("products:remove", args, null);
      return null;
    }
    case "products:importRows": {
      let created = 0;
      let updated = 0;
      const failed = [];
      const seen = new Set();
      args.rows.forEach((row, index) => {
        try {
          const productName = row.name?.trim();
          const sku = row.sku?.trim();
          if (!productName) throw new Error("Enter a name.");
          if (!sku) throw new Error("Enter a SKU.");
          const key = sku.toLowerCase();
          if (seen.has(key)) throw new Error("This SKU is repeated in the file.");
          seen.add(key);
          const costPrice = money(row.costPrice, "Cost price");
          const salePrice = money(row.salePrice, "Sale price");
          const qty = quantity(row.qty, "Quantity");
          const existing = all("products").find((product) => product.sku.toLowerCase() === key);
          let categoryId;
          if (row.category?.trim()) {
            categoryId = all("categories").find((category) => category.name.toLowerCase() === row.category.trim().toLowerCase())?._id
              ?? insert("categories", { name: row.category.trim() }, { dirty: 0 });
          }
          let brandId;
          if (row.brand?.trim()) {
            brandId = all("brands").find((brand) => brand.name.toLowerCase() === row.brand.trim().toLowerCase())?._id
              ?? insert("brands", { name: row.brand.trim() }, { dirty: 0 });
          }
          const fields = {
            name: productName,
            sku,
            location: row.location?.trim() || undefined,
            categoryId,
            brandId,
            costPrice,
            salePrice,
            reorderLevel: quantity(row.reorderLevel, "Reorder level"),
            qtyOnHand: qty,
            averageCost: costPrice,
            isActive: true,
          };
          if (existing) {
            patch("products", existing._id, fields);
            updated += 1;
          } else {
            insert("products", fields);
            created += 1;
          }
        } catch (caught) {
          failed.push({ row: index + 2, message: caught instanceof Error ? caught.message : "Could not import this row." });
        }
      });
      enqueue("products:importRows", args, null);
      return { created, updated, failed };
    }
    case "parties:create": {
      const partyName = args.name?.trim();
      if (!partyName) throw new Error("Enter a name.");
      const id = insert("parties", {
        code: nextCode(all("parties"), "code", /^P-(\d+)$/, "P-"),
        name: partyName,
        type: args.type,
        phone: args.phone?.trim() || undefined,
        address: args.address?.trim() || undefined,
        openingBalance: 0,
        isWalkIn: false,
        isActive: args.isActive,
      });
      enqueue("parties:create", args, id);
      return id;
    }
    case "parties:update": {
      const party = get("parties", args.id);
      if (!party) throw new Error("That party is no longer on the list.");
      const partyName = args.name?.trim();
      if (!partyName) throw new Error("Enter a name.");
      patch("parties", args.id, {
        name: partyName,
        type: args.type,
        phone: args.phone?.trim() || undefined,
        address: args.address?.trim() || undefined,
        isActive: args.isActive,
      });
      enqueue("parties:update", args, args.id);
      return null;
    }
    case "parties:remove": {
      const party = get("parties", args.id);
      if (!party) return null;
      if (party.isWalkIn) throw new Error("The walk-in customer stays on the list.");
      remove("parties", args.id);
      enqueue("parties:remove", args, null);
      return null;
    }
    case "categories:create":
    case "brands:create": {
      const table = name.startsWith("categories") ? "categories" : "brands";
      const label = table === "categories" ? "A category with this name already exists." : "A brand with this name already exists.";
      const id = insert(table, { name: uniqueName(table, args.name, undefined, label), description: args.description?.trim() || undefined });
      enqueue(name, args, id);
      return id;
    }
    case "categories:update":
    case "brands:update": {
      const table = name.startsWith("categories") ? "categories" : "brands";
      const label = table === "categories" ? "A category with this name already exists." : "A brand with this name already exists.";
      if (!get(table, args.id)) throw new Error(table === "categories" ? "That category is no longer on the list." : "That brand is no longer on the list.");
      patch(table, args.id, { name: uniqueName(table, args.name, args.id, label), description: args.description?.trim() || undefined });
      enqueue(name, args, args.id);
      return null;
    }
    case "categories:remove":
    case "brands:remove": {
      const table = name.startsWith("categories") ? "categories" : "brands";
      const field = table === "categories" ? "categoryId" : "brandId";
      if (!get(table, args.id)) return null;
      for (const product of all("products").filter((product) => product[field] === args.id)) patch("products", product._id, { [field]: undefined });
      remove(table, args.id);
      enqueue(name, args, null);
      return null;
    }
    case "expenseCategories:create": {
      const id = insert("expenseCategories", { name: uniqueName("expenseCategories", args.name, undefined, "An expense category with this name already exists.") });
      enqueue(name, args, id);
      return id;
    }
    case "expenseCategories:update": {
      if (!get("expenseCategories", args.id)) throw new Error("That category is no longer on the list.");
      patch("expenseCategories", args.id, { name: uniqueName("expenseCategories", args.name, args.id, "An expense category with this name already exists.") });
      enqueue(name, args, args.id);
      return null;
    }
    case "expenseCategories:remove": {
      if (!get("expenseCategories", args.id)) return null;
      if (all("expenses").some((expense) => expense.categoryId === args.id)) {
        throw new Error("This category is on an expense, so it stays on the list.");
      }
      remove("expenseCategories", args.id);
      enqueue(name, args, null);
      return null;
    }
    case "users:create": {
      const userName = uniqueName("users", args.name, undefined, "A user with this name already exists.");
      const email = userEmail(args.email);
      const role = userRole(args.role);
      const passwordHash = hashPassword(args.password, true);
      const hasAdmin = all("users").some((user) => user.role === "admin");
      if (role === "worker" && !hasAdmin) throw new Error("The first person has to be the admin.");
      if (role === "admin") demoteAdmins();
      const fields = { name: userName, email, passwordHash, role };
      const id = insert("users", fields);
      enqueue(name, fields, id);
      return id;
    }
    case "users:update": {
      const current = get("users", args.id);
      if (!current) throw new Error("That user is no longer on the list.");
      const userName = uniqueName("users", args.name, args.id, "A user with this name already exists.");
      const email = userEmail(args.email, args.id);
      const role = userRole(args.role);
      const nextHash = hashPassword(args.password, false);
      const passwordHash = nextHash ?? current.passwordHash;
      if (!passwordHash) throw new Error("Enter a password.");
      if (role === "worker" && current.role === "admin") {
        const otherAdmin = all("users").some((user) => user._id !== args.id && user.role === "admin");
        if (!otherAdmin) throw new Error("The shop needs one admin. Make someone else the admin first.");
      }
      if (role === "admin") demoteAdmins(args.id);
      const fields = { name: userName, email, passwordHash, role };
      patch("users", args.id, fields);
      enqueue(name, { id: args.id, ...fields }, args.id);
      return null;
    }
    case "users:remove": {
      const current = get("users", args.id);
      if (!current) return null;
      if (current.role === "admin") {
        throw new Error("The admin stays on the list. Make someone else the admin first.");
      }
      deleteSessions(args.id);
      remove("users", args.id);
      enqueue(name, { id: args.id }, null);
      return null;
    }
    case "expenses:create": {
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      if (!get("expenseCategories", args.categoryId)) throw new Error("Choose a category.");
      const amount = Number(args.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
      const id = insert("expenses", {
        date: args.date,
        categoryId: args.categoryId,
        amount: Math.round(amount * 100) / 100,
        paymentMethod: args.paymentMethod,
        payee: args.payee?.trim() || undefined,
        reference: args.reference?.trim() || undefined,
        description: args.description?.trim() || undefined,
      });
      enqueue(name, args, id);
      return id;
    }
    case "expenses:update": {
      if (!get("expenses", args.id)) throw new Error("That expense is no longer on the list.");
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      if (!get("expenseCategories", args.categoryId)) throw new Error("Choose a category.");
      const amount = Number(args.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
      patch("expenses", args.id, {
        date: args.date,
        categoryId: args.categoryId,
        amount: Math.round(amount * 100) / 100,
        paymentMethod: args.paymentMethod,
        payee: args.payee?.trim() || undefined,
        reference: args.reference?.trim() || undefined,
        description: args.description?.trim() || undefined,
      });
      enqueue(name, args, args.id);
      return null;
    }
    case "expenses:remove": {
      if (!get("expenses", args.id)) return null;
      remove("expenses", args.id);
      enqueue(name, args, null);
      return null;
    }
    case "invoices:create": {
      const customer = customerForInvoice(args.walkIn, args.customerId);
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      const number = args.number?.trim();
      if (!number) throw new Error("Enter an invoice number.");
      if (all("invoices").some((invoice) => invoice.number.toLowerCase() === number.toLowerCase())) {
        throw new Error("Another invoice already uses this number.");
      }
      const source = args.source ?? "invoice";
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
        priceList: args.priceList,
        otherCharges: money(args.otherCharges, "Amount"),
        discount: args.discountMode === "percent" ? args.discount : money(args.discount, "Amount"),
        discountMode: args.discountMode,
        cashReceived: args.cashReceived === undefined ? undefined : money(args.cashReceived, "Amount"),
        notes: args.notes?.trim() || undefined,
        invoiceMessage: args.invoiceMessage?.trim() || undefined,
      });
      const { total: subtotal, touched } = sellLines(id, args.date, args.lines);
      const total = billTotal(subtotal, args.otherCharges, args.discount, args.discountMode);
      if (source === "pos") {
        patch("invoices", id, { total, status: "paid", amountPaid: total });
        if (total > 0) {
          insert("payments", {
            number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
            partyId: customer._id,
            direction: "in",
            amount: total,
            date: args.date,
            invoiceId: id,
            note: "POS sale",
          }, { dirty: 0 });
        }
      } else {
        const paid = args.amountPaid === undefined ? 0 : money(args.amountPaid, "Amount");
        if (paid - total > 0.001) throw new Error("Paid amount is more than this bill.");
        patch("invoices", id, { total, amountPaid: paid, status: statusFor(total, paid) });
        if (paid > 0) {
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
      enqueue(name, args, id, touched);
      return id;
    }
    case "invoices:update": {
      const invoice = get("invoices", args.id);
      if (!invoice) throw new Error("That invoice is no longer on the list.");
      const customer = customerForInvoice(args.walkIn, args.customerId);
      const number = args.number?.trim();
      if (!number) throw new Error("Enter an invoice number.");
      if (all("invoices").some((row) => row._id !== args.id && row.number.toLowerCase() === number.toLowerCase())) {
        throw new Error("Another invoice already uses this number.");
      }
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
        paymentMethod: args.paymentMethod,
        priceList: args.priceList,
        otherCharges: money(args.otherCharges, "Amount"),
        discount: args.discountMode === "percent" ? args.discount : money(args.discount, "Amount"),
        discountMode: args.discountMode,
        notes: args.notes?.trim() || undefined,
        invoiceMessage: args.invoiceMessage?.trim() || undefined,
      });
      enqueue(name, args, args.id, [...restored, ...touched]);
      return null;
    }
    case "invoices:markPaid": {
      const invoice = get("invoices", args.id);
      if (!invoice) throw new Error("That invoice is no longer on the list.");
      const remaining = Math.round((invoice.total - invoice.amountPaid) * 100) / 100;
      if (invoice.status === "paid" || remaining <= 0) throw new Error("This invoice is already paid.");
      insert("payments", {
        number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
        partyId: invoice.customerId,
        direction: "in",
        amount: remaining,
        date: Date.now(),
        invoiceId: invoice._id,
        note: "Marked as paid",
      }, { dirty: 0 });
      patch("invoices", invoice._id, { status: "paid", amountPaid: invoice.total });
      enqueue(name, args, args.id);
      return null;
    }
    case "invoices:remove": {
      const invoice = get("invoices", args.id);
      if (!invoice) return null;
      if (all("salesReturns").some((row) => row.invoiceId === invoice._id)) {
        throw new Error("This invoice has a sales return, so it stays on the list.");
      }
      const touched = restoreInvoice(invoice._id);
      for (const payment of all("payments").filter((row) => row.invoiceId === invoice._id)) remove("payments", payment._id);
      remove("invoices", invoice._id);
      enqueue(name, args, null, touched);
      return null;
    }
    case "invoices:removePayment": {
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
      enqueue(name, args, null);
      return null;
    }
    case "purchases:create": {
      const vendor = get("parties", args.vendorId);
      if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
      const number = args.number?.trim();
      if (!number) throw new Error("Enter a bill number.");
      if (all("purchases").some((row) => row.number.toLowerCase() === number.toLowerCase())) throw new Error("That bill number is already used.");
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      if (!args.lines?.length) throw new Error("Add a product.");
      const id = insert("purchases", {
        number,
        vendorId: vendor._id,
        date: args.date,
        status: "unpaid",
        orderStatus: args.orderStatus,
        total: 0,
        amountPaid: 0,
        billingAddress: args.billingAddress?.trim() || undefined,
        supplierMessage: args.supplierMessage?.trim() || undefined,
        memo: args.memo?.trim() || undefined,
      });
      let total = 0;
      const ready = [];
      for (const line of args.lines) {
        const product = get("products", line.productId);
        if (!product) throw new Error("Choose a product that is still on the list.");
        const qty = positive(line.qty, "Quantity");
        const cost = money(line.cost, "Cost");
        const lineTotal = Math.round(qty * cost * 100) / 100;
        insert("purchaseLines", {
          purchaseId: id,
          productId: product._id,
          qty,
          cost,
          lineTotal,
          description: line.description?.trim() || undefined,
        }, { dirty: 0 });
        ready.push({ productId: product._id, qty, cost });
        total = Math.round((total + lineTotal) * 100) / 100;
      }
      const touched = args.orderStatus === "received" ? receiveLines(id, args.date, ready) : [];
      patch("purchases", id, { total, status: statusFor(total, 0) });
      enqueue(name, args, id, touched);
      return id;
    }
    case "purchases:update": {
      const purchase = get("purchases", args.id);
      if (!purchase) throw new Error("That purchase order is no longer on the list.");
      const vendor = get("parties", args.vendorId);
      if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
      const number = args.number?.trim();
      if (!number) throw new Error("Enter a bill number.");
      if (all("purchases").some((row) => row._id !== args.id && row.number.toLowerCase() === number.toLowerCase())) {
        throw new Error("That bill number is already used.");
      }
      const wasReceived = purchase.orderStatus === "received";
      const restored = wasReceived ? reverseReceipt(purchase._id) : [];
      for (const line of linesOf("purchaseLines", "purchaseId", purchase._id)) remove("purchaseLines", line._id);
      let total = 0;
      const ready = [];
      for (const line of args.lines ?? []) {
        const product = get("products", line.productId);
        if (!product) throw new Error("Choose a product that is still on the list.");
        const qty = positive(line.qty, "Quantity");
        const cost = money(line.cost, "Cost");
        const lineTotal = Math.round(qty * cost * 100) / 100;
        insert("purchaseLines", {
          purchaseId: purchase._id,
          productId: product._id,
          qty,
          cost,
          lineTotal,
          description: line.description?.trim() || undefined,
        }, { dirty: 0 });
        ready.push({ productId: product._id, qty, cost });
        total = Math.round((total + lineTotal) * 100) / 100;
      }
      const touched = args.orderStatus === "received" ? receiveLines(purchase._id, args.date, ready) : [];
      patch("purchases", purchase._id, {
        number,
        vendorId: vendor._id,
        date: args.date,
        orderStatus: args.orderStatus,
        total,
        status: statusFor(total, purchase.amountPaid),
        billingAddress: args.billingAddress?.trim() || undefined,
        supplierMessage: args.supplierMessage?.trim() || undefined,
        memo: args.memo?.trim() || undefined,
      });
      enqueue(name, args, args.id, [...restored, ...touched]);
      return null;
    }
    case "purchases:remove": {
      const purchase = get("purchases", args.id);
      if (!purchase) return null;
      if (all("purchaseReturns").some((row) => row.purchaseId === purchase._id)) {
        throw new Error("Delete the purchase return for this bill first.");
      }
      const touched = purchase.orderStatus === "received" ? reverseReceipt(purchase._id) : [];
      for (const line of linesOf("purchaseLines", "purchaseId", purchase._id)) remove("purchaseLines", line._id);
      for (const payment of all("payments").filter((row) => row.purchaseId === purchase._id)) remove("payments", payment._id);
      remove("purchases", purchase._id);
      enqueue(name, args, null, touched);
      return null;
    }
    case "salesReturns:create": {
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
      const id = insert("salesReturns", {
        number: nextCode(all("salesReturns"), "number", /^SR-(\d+)$/, "SR-"),
        customerId: args.customerId,
        invoiceId: args.invoiceId,
        date: args.date,
        total,
        refundMethod: args.refundMethod,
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
      enqueue(name, args, id, prepared.map((line) => line.product._id));
      return id;
    }
    case "salesReturns:remove": {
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
      enqueue(name, args, null, touched);
      return null;
    }
    case "purchaseReturns:create": {
      const vendor = get("parties", args.vendorId);
      if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
      if (!Number.isFinite(args.date)) throw new Error("Choose a return date.");
      if (!args.lines?.length) throw new Error("Add at least one product.");
      const reasons = ["Damaged", "Wrong item", "Defective", "Other"];
      const prepared = [];
      let total = 0;
      const touched = [];
      for (const line of args.lines) {
        const reason = line.reason?.trim();
        if (!reasons.includes(reason)) throw new Error("Choose a reason.");
        const product = get("products", line.productId);
        if (!product) throw new Error("Choose a product that is still on the list.");
        const qty = positive(line.qty, "Quantity");
        const rate = money(line.rate, "Rate");
        const lineTotal = Math.round(qty * rate * 100) / 100;
        if (line.deduct) {
          if (product.qtyOnHand + 0.0005 < qty) throw new Error(`${product.name} only has ${roundQty(product.qtyOnHand)} in stock.`);
          patch("products", product._id, { qtyOnHand: roundQty(product.qtyOnHand - qty) });
          touched.push(product._id);
        }
        prepared.push({ productId: product._id, qty, rate, lineTotal, reason, deduct: line.deduct });
        total = Math.round((total + lineTotal) * 100) / 100;
      }
      const id = insert("purchaseReturns", {
        number: nextCode(all("purchaseReturns"), "number", /^PR-(\d+)$/, "PR-"),
        vendorId: vendor._id,
        date: args.date,
        total,
        refundMethod: args.refundMethod,
        notes: args.notes?.trim() || undefined,
      });
      for (const line of prepared) {
        insert("purchaseReturnLines", {
          purchaseReturnId: id,
          productId: line.productId,
          qty: line.qty,
          cost: line.rate,
          lineTotal: line.lineTotal,
          reason: line.reason,
          deduct: line.deduct,
        }, { dirty: 0 });
        if (line.deduct) {
          insert("stockMovements", {
            productId: line.productId,
            date: args.date,
            qtyDelta: -line.qty,
            unitCost: line.rate,
            reason: "purchase_return",
            sourceId: id,
          }, { dirty: 0 });
        }
      }
      enqueue(name, args, id, touched);
      return id;
    }
    case "purchaseReturns:remove": {
      const row = get("purchaseReturns", args.id);
      if (!row) return null;
      const touched = [];
      for (const line of linesOf("purchaseReturnLines", "purchaseReturnId", row._id)) {
        if (line.deduct) {
          const product = get("products", line.productId);
          if (product) {
            patch("products", product._id, { qtyOnHand: roundQty(product.qtyOnHand + line.qty) });
            touched.push(product._id);
          }
        }
        remove("purchaseReturnLines", line._id);
      }
      for (const movement of all("stockMovements")) {
        if (movement.sourceId === row._id) remove("stockMovements", movement._id);
      }
      remove("purchaseReturns", row._id);
      enqueue(name, args, null, touched);
      return null;
    }
    case "vendorPayments:record": {
      const vendor = get("parties", args.vendorId);
      if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      if (!args.lines?.length) throw new Error("Choose a bill to pay.");
      for (const line of args.lines) {
        const amount = Number(line.amount);
        if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
        const purchase = get("purchases", line.purchaseId);
        if (!purchase || purchase.vendorId !== vendor._id) throw new Error("That bill is not for this vendor.");
        const open = Math.round((purchase.total - purchase.amountPaid) * 100) / 100;
        if (amount - open > 0.001) throw new Error(`${purchase.number} only has ${open} left to pay.`);
        const amountPaid = Math.round((purchase.amountPaid + amount) * 100) / 100;
        patch("purchases", purchase._id, { amountPaid, status: statusFor(purchase.total, amountPaid) });
        insert("payments", {
          number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
          partyId: vendor._id,
          direction: "out",
          amount: Math.round(amount * 100) / 100,
          date: args.date,
          purchaseId: purchase._id,
          note: args.note?.trim() || undefined,
          method: args.method,
          reference: args.reference?.trim() || undefined,
          bankName: args.method === "cash" ? undefined : args.bankName?.trim() || undefined,
          clearanceStatus: args.status,
        }, { dirty: 0 });
      }
      enqueue(name, args, null);
      return null;
    }
    case "vendorPayments:setStatus": {
      const payment = get("payments", args.id);
      if (!payment || payment.direction !== "out") throw new Error("That payment is no longer on the list.");
      patch("payments", payment._id, { clearanceStatus: args.status });
      enqueue(name, args, args.id);
      return null;
    }
    case "vendorPayments:remove": {
      const payment = get("payments", args.id);
      if (!payment || payment.direction !== "out") throw new Error("That payment is no longer on the list.");
      if (payment.purchaseId) {
        const purchase = get("purchases", payment.purchaseId);
        if (purchase) {
          const amountPaid = Math.max(0, Math.round((purchase.amountPaid - payment.amount) * 100) / 100);
          patch("purchases", purchase._id, { amountPaid, status: statusFor(purchase.total, amountPaid) });
        }
      }
      remove("payments", payment._id);
      enqueue(name, args, null);
      return null;
    }
    case "adjustments:create": {
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      if (!args.lines?.length) throw new Error("Add at least one product.");
      if (args.lines.length > 100) throw new Error("An adjustment can include up to 100 products.");
      const seen = new Set();
      for (const line of args.lines) {
        if (seen.has(line.productId)) throw new Error("Each product can only appear once.");
        seen.add(line.productId);
        positive(line.qty, "Quantity");
      }
      const id = insert("stockAdjustments", {
        number: nextCode(all("stockAdjustments"), "number", /^ADJ-(\d+)$/, "ADJ-"),
        date: args.date,
        reason: args.reason,
        reference: args.reference?.trim() || undefined,
        notes: args.notes?.trim() || undefined,
      });
      const touched = [];
      for (const line of args.lines) {
        const product = get("products", line.productId);
        if (!product) throw new Error("A product on this adjustment is no longer on the list.");
        const qty = positive(line.qty, "Quantity");
        const delta = line.direction === "in" ? qty : -qty;
        const nextQty = roundQty(product.qtyOnHand + delta);
        if (nextQty < 0) throw new Error(`${product.name} only has ${product.qtyOnHand} in stock.`);
        patch("products", product._id, { qtyOnHand: nextQty });
        touched.push(product._id);
        insert("stockAdjustmentLines", {
          adjustmentId: id,
          productId: product._id,
          direction: line.direction,
          qty,
          qtyBefore: product.qtyOnHand,
        }, { dirty: 0 });
        insert("stockMovements", {
          productId: product._id,
          date: args.date,
          qtyDelta: delta,
          unitCost: product.averageCost,
          reason: "adjustment",
          sourceId: id,
          note: args.reason,
        }, { dirty: 0 });
      }
      enqueue(name, args, id, touched);
      return id;
    }
    case "adjustments:remove": {
      const adjustment = get("stockAdjustments", args.id);
      if (!adjustment) return null;
      const touched = [];
      for (const line of linesOf("stockAdjustmentLines", "adjustmentId", args.id)) {
        const product = get("products", line.productId);
        if (product) {
          const delta = line.direction === "in" ? -line.qty : line.qty;
          const nextQty = roundQty(product.qtyOnHand + delta);
          if (nextQty < 0) throw new Error(`${product.name} no longer has enough stock to undo this adjustment.`);
          patch("products", product._id, { qtyOnHand: nextQty });
          touched.push(product._id);
        }
        remove("stockAdjustmentLines", line._id);
      }
      for (const movement of all("stockMovements")) {
        if (movement.sourceId === args.id) remove("stockMovements", movement._id);
      }
      remove("stockAdjustments", args.id);
      enqueue(name, args, null, touched);
      return null;
    }
    case "adjustments:resetAll": {
      if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
      const products = all("products").filter((product) => product.qtyOnHand > 0);
      if (products.length === 0) throw new Error("Every product is already at zero.");
      const id = insert("stockAdjustments", {
        number: nextCode(all("stockAdjustments"), "number", /^ADJ-(\d+)$/, "ADJ-"),
        date: args.date,
        reason: "count",
        reference: "RESET",
        notes: "Reset all stock to zero",
      });
      for (const product of products) {
        insert("stockAdjustmentLines", {
          adjustmentId: id,
          productId: product._id,
          direction: "out",
          qty: product.qtyOnHand,
          qtyBefore: product.qtyOnHand,
        }, { dirty: 0 });
        insert("stockMovements", {
          productId: product._id,
          date: args.date,
          qtyDelta: -product.qtyOnHand,
          unitCost: product.averageCost,
          reason: "adjustment",
          sourceId: id,
          note: "Reset all stock",
        }, { dirty: 0 });
        patch("products", product._id, { qtyOnHand: 0 });
      }
      enqueue(name, args, id, products.map((product) => product._id));
      return id;
    }
    default:
      throw new Error(`Unknown save ${name}`);
  }
}

export function storedFile(id) {
  return readFile(id);
}

export function keepUpload(bytes, mime) {
  return saveFile(bytes, mime);
}
