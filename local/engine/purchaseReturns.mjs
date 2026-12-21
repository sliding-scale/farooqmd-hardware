import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { linesOf, money, nextCode, positive, readBankAmount, roundQty } from "./shared.mjs";

export const queries = {
  "purchaseReturns:list"() {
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
          refundMethod: (row.bankAmount ?? 0) > 0 ? "split" : (row.refundMethod ?? "credit"),
          bankAmount: row.bankAmount ?? 0,
          notes: row.notes ?? "",
          lines,
        };
      })
      .sort((a, b) => b.date - a.date || a.number.localeCompare(b.number));
  },
};

export const mutations = {
  "purchaseReturns:create"(args) {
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
    // Split refund (cash + bank): saved as "cash" with bankAmount received through bankName.
    const bankAmount = readBankAmount(args.refundMethod, args.bankAmount, total);
    const id = insert("purchaseReturns", {
      number: nextCode(all("purchaseReturns"), "number", /^PR-(\d+)$/, "PR-"),
      vendorId: vendor._id,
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
    enqueue("purchaseReturns:create", args, id, touched);
    return id;
  },
  "purchaseReturns:remove"(args) {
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
    enqueue("purchaseReturns:remove", args, null, touched);
    return null;
  },
};
