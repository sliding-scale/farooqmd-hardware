import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { linesOf, money, nextCode, orderStatusFor, positive, readBankAmount, returnCredit, roundQty, statusFor } from "./shared.mjs";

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

function stockIsIn(purchase) {
  return purchase.orderStatus === "received" || purchase.stockReceived === true;
}

function readPayNow(value, open) {
  const amount = Math.round(Number(value ?? 0) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Amount paid must be zero or more.");
  if (amount - open > 0.001) throw new Error(`Amount paid cannot be more than ${open}.`);
  return amount;
}

const payMethods = ["cash", "bank", "transfer"];

function readPayMethod(args) {
  const method = args.payMethod ?? "cash";
  if (!payMethods.includes(method)) throw new Error("Choose a payment method.");
  const named = String(args.payBankName ?? "").trim() || undefined;
  // Split (cash + bank): saved as "cash" with payBankAmount paid from the named bank.
  return { method, bankName: method === "cash" ? undefined : named, splitBankName: named, bankAmount: args.payBankAmount };
}

function payWithOrder(purchaseId, vendorId, date, amount, how) {
  if (amount <= 0) return;
  const pay = (part, method, bankName) => {
    if (!(part > 0)) return;
    insert("payments", {
      number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
      partyId: vendorId,
      direction: "out",
      amount: part,
      date,
      purchaseId,
      note: "Paid with purchase order",
      method,
      bankName,
      clearanceStatus: "cleared",
    }, { dirty: 0 });
  };
  const bank = readBankAmount(how.method, how.bankAmount, amount);
  if (bank > 0) {
    pay(bank, "bank", how.splitBankName);
    pay(Math.round((amount - bank) * 100) / 100, "cash", undefined);
    return;
  }
  pay(amount, how.method, how.bankName);
}

function writeLines(purchaseId, lines) {
  let total = 0;
  const ready = [];
  for (const line of lines) {
    const product = get("products", line.productId);
    if (!product) throw new Error("Choose a product that is still on the list.");
    const qty = positive(line.qty, "Quantity");
    const cost = money(line.cost, "Cost");
    const lineTotal = Math.round(qty * cost * 100) / 100;
    insert("purchaseLines", {
      purchaseId,
      productId: product._id,
      qty,
      cost,
      lineTotal,
      description: line.description?.trim() || undefined,
    }, { dirty: 0 });
    ready.push({ productId: product._id, qty, cost });
    total = Math.round((total + lineTotal) * 100) / 100;
  }
  return { total, ready };
}

export const queries = {
  "purchases:list"() {
    return all("purchases")
      .map((purchase) => ({
        id: purchase._id,
        number: purchase.number,
        vendorName: get("parties", purchase.vendorId)?.name ?? "Vendor",
        date: purchase.date,
        orderStatus: orderStatusFor(purchase.status),
        stockReceived: stockIsIn(purchase),
        paymentStatus: purchase.status,
        total: purchase.total,
        amountPaid: purchase.amountPaid,
      }))
      .sort((a, b) => b.date - a.date || b.number.localeCompare(a.number));
  },
  "purchases:get"(args) {
    const purchase = get("purchases", args.id);
    if (!purchase) return null;
    return {
      ...purchase,
      orderStatus: orderStatusFor(purchase.status),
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
  },
  "purchases:suggestNumber"() {
    return nextCode(all("purchases"), "number", /^PO-(\d+)$/, "PO-");
  },
  "purchases:payables"(args) {
    const party = get("parties", args.vendorId);
    if (!party || party.type === "customer" || party.isWalkIn) return null;
    const owed = all("purchases")
      .filter((purchase) => purchase.vendorId === args.vendorId)
      .reduce((sum, purchase) => sum + (purchase.total - purchase.amountPaid), 0);
    const returned = returnCredit(
      "vendor",
      all("purchaseReturns").filter((row) => row.vendorId === args.vendorId),
    );
    return { name: party.name, balance: Math.round(((party.vendorOpeningBalance ?? 0) + owed - returned) * 100) / 100 };
  },
};

export const mutations = {
  "purchases:create"(args) {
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
      stockReceived: true,
      total: 0,
      amountPaid: 0,
      billingAddress: args.billingAddress?.trim() || undefined,
      supplierMessage: args.supplierMessage?.trim() || undefined,
      memo: args.memo?.trim() || undefined,
    });
    const { total, ready } = writeLines(id, args.lines);
    const touched = receiveLines(id, args.date, ready);
    const paid = readPayNow(args.payNow, total);
    payWithOrder(id, vendor._id, args.date, paid, readPayMethod(args));
    const status = statusFor(total, paid);
    patch("purchases", id, { total, amountPaid: paid, status, orderStatus: orderStatusFor(status) });
    enqueue("purchases:create", args, id, touched);
    return id;
  },
  "purchases:update"(args) {
    const purchase = get("purchases", args.id);
    if (!purchase) throw new Error("That purchase order is no longer on the list.");
    const vendor = get("parties", args.vendorId);
    if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
    const number = args.number?.trim();
    if (!number) throw new Error("Enter a bill number.");
    if (all("purchases").some((row) => row._id !== args.id && row.number.toLowerCase() === number.toLowerCase())) {
      throw new Error("That bill number is already used.");
    }
    const wasReceived = stockIsIn(purchase);
    const restored = wasReceived ? reverseReceipt(purchase._id) : [];
    for (const line of linesOf("purchaseLines", "purchaseId", purchase._id)) remove("purchaseLines", line._id);
    const { total, ready } = writeLines(purchase._id, args.lines ?? []);
    const touched = receiveLines(purchase._id, args.date, ready);
    const paid = readPayNow(args.payNow, Math.max(0, Math.round((total - purchase.amountPaid) * 100) / 100));
    payWithOrder(purchase._id, vendor._id, args.date, paid, readPayMethod(args));
    const amountPaid = Math.round((purchase.amountPaid + paid) * 100) / 100;
    patch("purchases", purchase._id, {
      number,
      vendorId: vendor._id,
      date: args.date,
      orderStatus: orderStatusFor(statusFor(total, amountPaid)),
      stockReceived: true,
      total,
      amountPaid,
      status: statusFor(total, amountPaid),
      billingAddress: args.billingAddress?.trim() || undefined,
      supplierMessage: args.supplierMessage?.trim() || undefined,
      memo: args.memo?.trim() || undefined,
    });
    enqueue("purchases:update", args, args.id, [...restored, ...touched]);
    return null;
  },
  "purchases:remove"(args) {
    const purchase = get("purchases", args.id);
    if (!purchase) return null;
    if (all("purchaseReturns").some((row) => row.purchaseId === purchase._id)) {
      throw new Error("Delete the purchase return for this bill first.");
    }
    const touched = stockIsIn(purchase) ? reverseReceipt(purchase._id) : [];
    for (const line of linesOf("purchaseLines", "purchaseId", purchase._id)) remove("purchaseLines", line._id);
    for (const payment of all("payments").filter((row) => row.purchaseId === purchase._id)) remove("payments", payment._id);
    remove("purchases", purchase._id);
    enqueue("purchases:remove", args, null, touched);
    return null;
  },
};
