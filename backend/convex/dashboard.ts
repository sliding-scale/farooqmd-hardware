import { v } from "convex/values";
import { query } from "./_generated/server";

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function inRange(date: number, start: number, end: number) {
  return date >= start && date < end;
}

export const summary = query({
  args: {
    todayStart: v.number(),
    todayEnd: v.number(),
    monthStart: v.number(),
    monthEnd: v.number(),
    previousMonthStart: v.number(),
  },
  handler: async (ctx, args) => {
    const [invoices, invoiceLines, purchases, products, units, parties, returns, returnLines, expenses] =
      await Promise.all([
        ctx.db.query("invoices").collect(),
        ctx.db.query("invoiceLines").collect(),
        ctx.db.query("purchases").collect(),
        ctx.db.query("products").collect(),
        ctx.db.query("units").collect(),
        ctx.db.query("parties").collect(),
        ctx.db.query("salesReturns").collect(),
        ctx.db.query("salesReturnLines").collect(),
        ctx.db.query("expenses").collect(),
      ]);

    const partyName = new Map(parties.map((party) => [party._id, party.name]));
    const unitName = new Map(units.map((unit) => [unit._id, unit.name]));

    const todayInvoices = invoices.filter((invoice) =>
      inRange(invoice.date, args.todayStart, args.todayEnd),
    );
    const todayPurchases = purchases.filter((purchase) =>
      inRange(purchase.date, args.todayStart, args.todayEnd),
    );

    const linesByInvoice = new Map<string, { qty: number; unitCost: number }[]>();
    for (const line of invoiceLines) {
      const rows = linesByInvoice.get(line.invoiceId) ?? [];
      rows.push({ qty: line.qty, unitCost: line.unitCost });
      linesByInvoice.set(line.invoiceId, rows);
    }
    const linesByReturn = new Map<string, { qty: number; unitCost: number }[]>();
    for (const line of returnLines) {
      const rows = linesByReturn.get(line.salesReturnId) ?? [];
      rows.push({ qty: line.qty, unitCost: line.unitCost });
      linesByReturn.set(line.salesReturnId, rows);
    }

    function profitBetween(start: number, end: number) {
      let revenue = 0;
      let cost = 0;
      for (const invoice of invoices) {
        if (!inRange(invoice.date, start, end)) continue;
        revenue += invoice.total;
        for (const line of linesByInvoice.get(invoice._id) ?? []) {
          cost += line.qty * line.unitCost;
        }
      }
      let returned = 0;
      let returnedCost = 0;
      for (const row of returns) {
        if (!inRange(row.date, start, end)) continue;
        returned += row.total;
        for (const line of linesByReturn.get(row._id) ?? []) {
          returnedCost += line.qty * line.unitCost;
        }
      }
      let spent = 0;
      for (const expense of expenses) {
        if (!inRange(expense.date, start, end)) continue;
        spent += expense.amount;
      }
      return roundMoney(revenue - cost - (returned - returnedCost) - spent);
    }

    const lowStock = products
      .filter((product) => product.qtyOnHand <= product.reorderLevel)
      .map((product) => {
        const level =
          product.reorderLevel > 0
            ? Math.max(0, Math.min(100, Math.round((product.qtyOnHand / product.reorderLevel) * 100)))
            : 0;
        return {
          id: product._id,
          name: product.name,
          sku: product.sku,
          qty: product.qtyOnHand,
          unit: product.unitId ? (unitName.get(product.unitId) ?? "") : "",
          reorderLevel: product.reorderLevel,
          level,
        };
      })
      .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));

    const recentInvoices = [...invoices]
      .sort((a, b) => b.date - a.date || b.number.localeCompare(a.number))
      .slice(0, 5)
      .map((invoice) => ({
        id: invoice._id,
        number: invoice.number,
        date: invoice.date,
        customer: partyName.get(invoice.customerId) ?? "Unknown",
        amount: invoice.total,
        status: invoice.status,
      }));

    const stockValue = products.reduce(
      (sum, product) => sum + product.qtyOnHand * product.costPrice,
      0,
    );

    return {
      todaySales: roundMoney(todayInvoices.reduce((sum, invoice) => sum + invoice.total, 0)),
      todayInvoiceCount: todayInvoices.length,
      todayUnpaidCount: todayInvoices.filter((invoice) => invoice.status !== "paid").length,
      todayPurchases: roundMoney(todayPurchases.reduce((sum, purchase) => sum + purchase.total, 0)),
      todayPurchaseCount: todayPurchases.length,
      stockValue: roundMoney(stockValue),
      lowStockCount: lowStock.length,
      monthProfit: profitBetween(args.monthStart, args.monthEnd),
      previousMonthProfit: profitBetween(args.previousMonthStart, args.monthStart),
      recentInvoices,
      lowStock: lowStock.slice(0, 5),
    };
  },
});
