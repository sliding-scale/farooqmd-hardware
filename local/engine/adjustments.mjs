import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { linesOf, nextCode, positive, roundQty } from "./shared.mjs";

export const queries = {
  "adjustments:list"() {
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
  },
};

export const mutations = {
  "adjustments:create"(args) {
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
    enqueue("adjustments:create", args, id, touched);
    return id;
  },
  "adjustments:remove"(args) {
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
    enqueue("adjustments:remove", args, null, touched);
    return null;
  },
  "adjustments:resetAll"(args) {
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
    enqueue("adjustments:resetAll", args, id, products.map((product) => product._id));
    return id;
  },
};
