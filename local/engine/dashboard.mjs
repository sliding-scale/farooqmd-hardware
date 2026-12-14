import { all, get } from "../db.mjs";
import { linesOf } from "./shared.mjs";

export const queries = {
  "dashboard:summary"(args) {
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
  },
};

export const mutations = {};
