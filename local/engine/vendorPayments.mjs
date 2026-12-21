import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { nextCode, orderStatusFor, readBankAmount, returnCredit, splitAcross, statusFor } from "./shared.mjs";

export const queries = {
  "vendorPayments:openBills"(args) {
    const party = get("parties", args.vendorId);
    if (!party || party.type === "customer" || party.isWalkIn) return { name: "", balance: 0, bills: [] };
    const owed = all("purchases").filter((purchase) => purchase.vendorId === args.vendorId);
    const returned = returnCredit(
      "vendor",
      all("purchaseReturns").filter((row) => row.vendorId === args.vendorId),
    );
    const open = owed.reduce((sum, purchase) => sum + (purchase.total - purchase.amountPaid), 0);
    return {
      name: party.name,
      balance: Math.round(((party.vendorOpeningBalance ?? 0) + open - returned) * 100) / 100,
      bills: owed
        .map((purchase) => ({
          id: purchase._id,
          number: purchase.number,
          date: purchase.date,
          open: Math.round((purchase.total - purchase.amountPaid) * 100) / 100,
        }))
        .filter((bill) => bill.open > 0.001),
    };
  },
  "vendorPayments:transactions"() {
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
          billTotal: purchase ? purchase.total : null,
          billOpen: purchase ? Math.max(0, Math.round((purchase.total - purchase.amountPaid) * 100) / 100) : null,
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
  },
};

export const mutations = {
  "vendorPayments:record"(args) {
    const vendor = get("parties", args.vendorId);
    if (!vendor || vendor.type === "customer" || vendor.isWalkIn) throw new Error("Choose a vendor.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (!args.lines?.length) throw new Error("Choose a bill to pay.");
    const amounts = args.lines.map((line) => Math.round(Number(line.amount) * 100) / 100);
    const total = amounts.reduce((sum, amount) => sum + (Number.isFinite(amount) ? amount : 0), 0);
    // Split (cash + bank): the bank amount pays the first bills, the rest is cash.
    const bank = readBankAmount(args.method, args.bankAmount, total);
    const parts = splitAcross(amounts, bank);
    const bankName = args.bankName?.trim() || undefined;
    for (const [index, line] of args.lines.entries()) {
      const amount = Number(line.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
      const purchase = get("purchases", line.purchaseId);
      if (!purchase || purchase.vendorId !== vendor._id) throw new Error("That bill is not for this vendor.");
      const open = Math.round((purchase.total - purchase.amountPaid) * 100) / 100;
      if (amount - open > 0.001) throw new Error(`${purchase.number} only has ${open} left to pay.`);
      const amountPaid = Math.round((purchase.amountPaid + amount) * 100) / 100;
      const status = statusFor(purchase.total, amountPaid);
      patch("purchases", purchase._id, { amountPaid, status, orderStatus: orderStatusFor(status) });
      const pay = (part, method, partBank) => {
        if (!(part > 0)) return;
        insert("payments", {
          number: nextCode(all("payments"), "number", /^PMT-(\d+)$/, "PMT-"),
          partyId: vendor._id,
          direction: "out",
          amount: part,
          date: args.date,
          purchaseId: purchase._id,
          note: args.note?.trim() || undefined,
          method,
          reference: args.reference?.trim() || undefined,
          bankName: partBank,
          clearanceStatus: args.status,
        }, { dirty: 0 });
      };
      if (bank > 0) {
        pay(parts[index].bank, "bank", bankName);
        pay(parts[index].cash, "cash", undefined);
      } else {
        pay(Math.round(amount * 100) / 100, args.method, args.method === "cash" ? undefined : bankName);
      }
    }
    enqueue("vendorPayments:record", args, null);
    return null;
  },
  "vendorPayments:setStatus"(args) {
    const payment = get("payments", args.id);
    if (!payment || payment.direction !== "out") throw new Error("That payment is no longer on the list.");
    patch("payments", payment._id, { clearanceStatus: args.status });
    enqueue("vendorPayments:setStatus", args, args.id);
    return null;
  },
  "vendorPayments:remove"(args) {
    const payment = get("payments", args.id);
    if (!payment || payment.direction !== "out") throw new Error("That payment is no longer on the list.");
    if (payment.purchaseId) {
      const purchase = get("purchases", payment.purchaseId);
      if (purchase) {
        const amountPaid = Math.max(0, Math.round((purchase.amountPaid - payment.amount) * 100) / 100);
        const status = statusFor(purchase.total, amountPaid);
      patch("purchases", purchase._id, { amountPaid, status, orderStatus: orderStatusFor(status) });
      }
    }
    remove("payments", payment._id);
    enqueue("vendorPayments:remove", args, null);
    return null;
  },
};
