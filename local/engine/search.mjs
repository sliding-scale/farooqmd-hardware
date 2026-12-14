import { all, get } from "../db.mjs";

export const queries = {
  "search:lookup"(args) {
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
  },
};

export const mutations = {};
