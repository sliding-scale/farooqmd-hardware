import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";

function matches(term: string, values: Array<string | undefined>) {
  return values.some((value) => value?.toLowerCase().includes(term));
}

export const lookup = query({
  args: {
    term: v.string(),
    limit: v.number(),
  },
  handler: async (ctx, args) => {
    const term = args.term.trim().toLowerCase();
    const limit = Math.min(Math.max(args.limit, 1), 20);
    if (!term) {
      return { parties: [], products: [], invoices: [], hasMore: false };
    }

    const partyMatches = (await ctx.db.query("parties").collect()).filter((party) =>
      matches(term, [party.name, party.code, party.phone]),
    );
    const parties = partyMatches.slice(0, limit).map((party) => ({
      id: party._id,
      name: party.name,
      code: party.code,
      type: party.type,
      phone: party.phone ?? "",
    }));

    const productMatches = (await ctx.db.query("products").collect()).filter((product) =>
      matches(term, [product.name, product.sku, product.location]),
    );
    const products = productMatches.slice(0, limit).map((product) => ({
      id: product._id,
      name: product.name,
      sku: product.sku,
      salePrice: product.salePrice,
    }));

    const invoiceMatches: {
      id: Id<"invoices">;
      number: string;
      total: number;
      customerName: string;
    }[] = [];
    for (const invoice of await ctx.db.query("invoices").collect()) {
      const customer = await ctx.db.get(invoice.customerId);
      if (!matches(term, [invoice.number, customer?.name])) continue;
      invoiceMatches.push({
        id: invoice._id,
        number: invoice.number,
        total: invoice.total,
        customerName: customer?.name ?? "Customer",
      });
    }
    const invoices = invoiceMatches.slice(0, limit);

    return {
      parties,
      products,
      invoices,
      hasMore:
        partyMatches.length > limit ||
        productMatches.length > limit ||
        invoiceMatches.length > limit,
    };
  },
});
