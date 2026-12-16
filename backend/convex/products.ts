import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";

const genericUnits = ["Piece", "Box", "Kg", "Meter"];

async function unitIdFor(ctx: MutationCtx, name: string | undefined) {
  const trimmed = name?.trim();
  if (!trimmed) return undefined;
  if (!genericUnits.includes(trimmed)) throw new Error("Choose a unit.");
  const existing = (await ctx.db.query("units").collect()).find((unit) => unit.name === trimmed);
  if (existing) return existing._id;
  return await ctx.db.insert("units", { name: trimmed });
}

const importRow = v.object({
  name: v.string(),
  sku: v.string(),
  location: v.string(),
  category: v.string(),
  brand: v.string(),
  costPrice: v.number(),
  salePrice: v.number(),
  qty: v.number(),
  reorderLevel: v.number(),
});

function money(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be zero or more.`);
  return Math.round(value * 100) / 100;
}

function quantity(value: number, label: string) {
  if (!Number.isFinite(value) || value < 0) throw new Error(`${label} must be zero or more.`);
  return value;
}

async function nextSku(ctx: QueryCtx | MutationCtx) {
  const products = await ctx.db.query("products").collect();
  let max = 0;
  const taken = new Set<string>();
  for (const product of products) {
    taken.add(product.sku.toLowerCase());
    const match = /^P(\d+)$/i.exec(product.sku);
    if (match) max = Math.max(max, Number(match[1]));
  }
  let next = max + 1;
  let sku = `P${String(next).padStart(4, "0")}`;
  while (taken.has(sku.toLowerCase())) {
    next += 1;
    sku = `P${String(next).padStart(4, "0")}`;
  }
  return sku;
}

async function assertSku(ctx: MutationCtx, sku: string, exceptId?: Id<"products">) {
  const trimmed = sku.trim();
  if (!trimmed) throw new Error("Enter a SKU.");
  const products = await ctx.db.query("products").collect();
  const taken = products.some(
    (product) => product._id !== exceptId && product.sku.toLowerCase() === trimmed.toLowerCase(),
  );
  if (taken) throw new Error("Another product already uses this SKU.");
  return trimmed;
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const products = await ctx.db.query("products").collect();
    return await Promise.all(
      products.map(async (product) => ({
        ...product,
        imageUrl: product.imageId ? await ctx.storage.getUrl(product.imageId) : null,
      })),
    );
  },
});

export const generateUploadUrl = mutation({
  args: {},
  handler: async (ctx) => {
    return await ctx.storage.generateUploadUrl();
  },
});

export const suggestSku = query({
  args: {},
  handler: async (ctx) => {
    return await nextSku(ctx);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    sku: v.optional(v.string()),
    categoryId: v.id("categories"),
    brandId: v.optional(v.id("brands")),
    unit: v.optional(v.string()),
    packSize: v.number(),
    qty: v.number(),
    costPrice: v.number(),
    salePrice: v.number(),
    reorderLevel: v.optional(v.number()),
    imageId: v.optional(v.id("_storage")),
  },
  handler: async (ctx, args) => {
    const name = args.name.trim();
    if (!name) throw new Error("Enter a name.");
    if (!Number.isFinite(args.packSize) || args.packSize <= 0) {
      throw new Error("Pack size must be more than zero.");
    }
    const enteredSku = args.sku?.trim();
    const sku = enteredSku ? await assertSku(ctx, enteredSku) : await nextSku(ctx);
    const qty = quantity(args.qty, "Initial quantity");
    const costPrice = money(args.costPrice, "Cost price");
    const salePrice = money(args.salePrice, "Sell price");
    const reorderLevel = quantity(args.reorderLevel ?? 0, "Low stock level");
    const productId = await ctx.db.insert("products", {
      name,
      sku,
      categoryId: args.categoryId,
      brandId: args.brandId,
      unitId: await unitIdFor(ctx, args.unit),
      packSize: args.packSize,
      imageId: args.imageId,
      qtyOnHand: qty,
      costPrice,
      salePrice,
      averageCost: costPrice,
      reorderLevel,
      isActive: true,
    });
    if (qty > 0) {
      await ctx.db.insert("stockMovements", {
        productId,
        date: Date.now(),
        qtyDelta: qty,
        unitCost: costPrice,
        reason: "adjustment",
        sourceId: productId,
        note: "Opening stock",
      });
    }
    return productId;
  },
});

export const update = mutation({
  args: {
    id: v.id("products"),
    name: v.string(),
    sku: v.string(),
    location: v.string(),
    categoryId: v.optional(v.id("categories")),
    brandId: v.optional(v.id("brands")),
    costPrice: v.number(),
    salePrice: v.number(),
    reorderLevel: v.number(),
    addStock: v.number(),
  },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.id);
    if (!product) throw new Error("That product is no longer on the list.");
    const name = args.name.trim();
    if (!name) throw new Error("Enter a name.");
    const sku = await assertSku(ctx, args.sku, args.id);
    const addStock = quantity(args.addStock, "Stock to add");
    const costPrice = money(args.costPrice, "Cost price");
    const salePrice = money(args.salePrice, "Sale price");
    const reorderLevel = quantity(args.reorderLevel, "Reorder level");
    const qtyOnHand = product.qtyOnHand + addStock;
    const averageCost =
      addStock > 0
        ? qtyOnHand === 0
          ? costPrice
          : (product.qtyOnHand * product.averageCost + addStock * costPrice) / qtyOnHand
        : product.averageCost;

    await ctx.db.patch(args.id, {
      name,
      sku,
      location: args.location.trim() || undefined,
      categoryId: args.categoryId,
      brandId: args.brandId,
      costPrice,
      salePrice,
      reorderLevel,
      qtyOnHand,
      averageCost,
    });

    if (addStock > 0) {
      await ctx.db.insert("stockMovements", {
        productId: args.id,
        date: Date.now(),
        qtyDelta: addStock,
        unitCost: costPrice,
        reason: "adjustment",
        sourceId: args.id,
        note: "Stock added from the product list",
      });
    }
  },
});

export const remove = mutation({
  args: { id: v.id("products") },
  handler: async (ctx, args) => {
    const product = await ctx.db.get(args.id);
    if (!product) return;
    const [invoiceLines, purchaseLines, salesReturnLines, purchaseReturnLines] =
      await Promise.all([
        ctx.db.query("invoiceLines").collect(),
        ctx.db.query("purchaseLines").collect(),
        ctx.db.query("salesReturnLines").collect(),
        ctx.db.query("purchaseReturnLines").collect(),
      ]);
    const used = [
      ...invoiceLines,
      ...purchaseLines,
      ...salesReturnLines,
      ...purchaseReturnLines,
    ].some((line) => line.productId === args.id);
    if (used) throw new Error("This product is on a sale or purchase, so it stays on the list.");
    const onAdjustment = await ctx.db
      .query("stockAdjustmentLines")
      .withIndex("by_product", (q) => q.eq("productId", args.id))
      .first();
    if (onAdjustment) {
      throw new Error("This product is on a stock adjustment, so it stays on the list.");
    }
    const movements = await ctx.db
      .query("stockMovements")
      .withIndex("by_product", (q) => q.eq("productId", args.id))
      .collect();
    for (const movement of movements) await ctx.db.delete(movement._id);
    if (product.imageId) await ctx.storage.delete(product.imageId);
    await ctx.db.delete(args.id);
  },
});

export const importRows = mutation({
  args: { rows: v.array(importRow) },
  handler: async (ctx, args) => {
    if (args.rows.length > 500) throw new Error("Import up to 500 rows at a time.");
    const failed: { row: number; message: string }[] = [];
    const seen = new Set<string>();
    let created = 0;
    let updated = 0;
    const products = await ctx.db.query("products").collect();
    const bySku = new Map(
      products.map((product) => [
        product.sku.toLowerCase(),
        { id: product._id, qtyOnHand: product.qtyOnHand },
      ]),
    );
    const categoryByName = new Map(
      (await ctx.db.query("categories").collect()).map((category) => [
        category.name.toLowerCase(),
        category._id,
      ]),
    );
    const brandByName = new Map(
      (await ctx.db.query("brands").collect()).map((brand) => [brand.name.toLowerCase(), brand._id]),
    );

    async function categoryIdFor(name: string) {
      const trimmed = name.trim();
      if (!trimmed) return undefined;
      const key = trimmed.toLowerCase();
      const found = categoryByName.get(key);
      if (found) return found;
      const id = await ctx.db.insert("categories", { name: trimmed });
      categoryByName.set(key, id);
      return id;
    }

    async function brandIdFor(name: string) {
      const trimmed = name.trim();
      if (!trimmed) return undefined;
      const key = trimmed.toLowerCase();
      const found = brandByName.get(key);
      if (found) return found;
      const id = await ctx.db.insert("brands", { name: trimmed });
      brandByName.set(key, id);
      return id;
    }

    for (const [index, row] of args.rows.entries()) {
      const rowNumber = index + 2;
      try {
        const name = row.name.trim();
        const sku = row.sku.trim();
        if (!name) throw new Error("Enter a name.");
        if (!sku) throw new Error("Enter a SKU.");
        const key = sku.toLowerCase();
        if (seen.has(key)) throw new Error("This SKU is repeated in the file.");
        seen.add(key);
        const costPrice = money(row.costPrice, "Cost price");
        const salePrice = money(row.salePrice, "Sale price");
        const qty = quantity(row.qty, "Quantity");
        const reorderLevel = quantity(row.reorderLevel, "Reorder level");
        const categoryId = await categoryIdFor(row.category);
        const brandId = await brandIdFor(row.brand);
        const fields = {
          name,
          sku,
          location: row.location.trim() || undefined,
          categoryId,
          brandId,
          costPrice,
          salePrice,
          reorderLevel,
          qtyOnHand: qty,
          averageCost: costPrice,
          isActive: true,
        };
        const existing = bySku.get(key);
        if (existing) {
          await ctx.db.patch(existing.id, fields);
          const delta = qty - existing.qtyOnHand;
          if (delta !== 0) {
            await ctx.db.insert("stockMovements", {
              productId: existing.id,
              date: Date.now(),
              qtyDelta: delta,
              unitCost: costPrice,
              reason: "adjustment",
              sourceId: existing.id,
              note: "Quantity set from a CSV import",
            });
          }
          existing.qtyOnHand = qty;
          updated += 1;
        } else {
          const productId = await ctx.db.insert("products", fields);
          bySku.set(key, { id: productId, qtyOnHand: qty });
          if (qty > 0) {
            await ctx.db.insert("stockMovements", {
              productId,
              date: Date.now(),
              qtyDelta: qty,
              unitCost: costPrice,
              reason: "adjustment",
              sourceId: productId,
              note: "Opening stock from a CSV import",
            });
          }
          created += 1;
        }
      } catch (caught) {
        failed.push({
          row: rowNumber,
          message: caught instanceof Error ? caught.message : "Could not import this row.",
        });
      }
    }

    return { created, updated, failed };
  },
});
