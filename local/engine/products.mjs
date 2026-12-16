import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { money, nextCode, quantity } from "./shared.mjs";

const units = ["Piece", "Box", "Kg", "Meter"];

function unitIdFor(name) {
  const trimmed = name?.trim();
  if (!trimmed) return undefined;
  if (!units.includes(trimmed)) throw new Error("Choose a unit.");
  const existing = all("units").find((unit) => unit.name === trimmed);
  if (existing) return existing._id;
  return insert("units", { name: trimmed }, { dirty: 0 });
}

function suggestSku() {
  return nextCode(all("products"), "sku", /^P(\d+)$/i, "P");
}

export const queries = {
  "products:list"() {
    return all("products").map((product) => ({
      ...product,
      imageUrl: product.imageUrl ?? (String(product.imageId ?? "").startsWith("file_") ? `http://127.0.0.1:4180/files/${product.imageId}` : null),
    }));
  },
  "products:suggestSku"() {
    return suggestSku();
  },
};

export const mutations = {
  "products:generateUploadUrl"() {
    return "http://127.0.0.1:4180/upload";
  },
  "products:suggestSku"() {
    return suggestSku();
  },
  "products:create"(args) {
    const productName = args.name?.trim();
    if (!productName) throw new Error("Enter a name.");
    if (!Number.isFinite(Number(args.packSize)) || Number(args.packSize) <= 0) throw new Error("Pack size must be more than zero.");
    const entered = String(args.sku ?? "").trim();
    const sku = entered || suggestSku();
    if (all("products").some((row) => row.sku.toLowerCase() === sku.toLowerCase())) {
      throw new Error("Another product already uses this SKU.");
    }
    const qty = quantity(args.qty, "Initial quantity");
    const costPrice = money(args.costPrice, "Cost price");
    const salePrice = money(args.salePrice, "Sell price");
    const reorderLevel = quantity(args.reorderLevel ?? 0, "Low stock level");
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
      reorderLevel,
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
    enqueue("products:create", { ...args, sku }, id, qty > 0 ? [id] : []);
    return id;
  },
  "products:update"(args) {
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
  },
  "products:remove"(args) {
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
  },
  "products:importRows"(args) {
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
  },
};
