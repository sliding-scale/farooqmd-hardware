import { all, enqueue, get, insert, patch, remove } from "../db.mjs";
import { readBankAmount, uniqueName } from "./shared.mjs";

// The bank side of an expense. Split (cash + bank) is saved as "cash" with bankAmount paid from bankName.
function expensePayment(args, amount) {
  const bankAmount = readBankAmount(args.paymentMethod, args.bankAmount, Math.round(amount * 100) / 100);
  const named = args.bankName?.trim() || undefined;
  return {
    bankName: args.paymentMethod === "cash" && !(bankAmount > 0) ? undefined : named,
    bankAmount: bankAmount > 0 ? bankAmount : undefined,
  };
}

export const queries = {
  "expenseCategories:list"() {
    return all("expenseCategories");
  },
  "expenses:list"() {
    return all("expenses")
      .map((expense) => ({
        ...expense,
        categoryName: get("expenseCategories", expense.categoryId)?.name ?? "Removed category",
      }))
      .sort((a, b) => b.date - a.date);
  },
};

export const mutations = {
  "expenseCategories:create"(args) {
    const id = insert("expenseCategories", {
      name: uniqueName("expenseCategories", args.name, undefined, "An expense category with this name already exists."),
    });
    enqueue("expenseCategories:create", args, id);
    return id;
  },
  "expenseCategories:update"(args) {
    if (!get("expenseCategories", args.id)) throw new Error("That category is no longer on the list.");
    patch("expenseCategories", args.id, {
      name: uniqueName("expenseCategories", args.name, args.id, "An expense category with this name already exists."),
    });
    enqueue("expenseCategories:update", args, args.id);
    return null;
  },
  "expenseCategories:remove"(args) {
    if (!get("expenseCategories", args.id)) return null;
    if (all("expenses").some((expense) => expense.categoryId === args.id)) {
      throw new Error("This category is on an expense, so it stays on the list.");
    }
    remove("expenseCategories", args.id);
    enqueue("expenseCategories:remove", args, null);
    return null;
  },
  "expenses:create"(args) {
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (!get("expenseCategories", args.categoryId)) throw new Error("Choose a category.");
    const amount = Number(args.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
    const id = insert("expenses", {
      date: args.date,
      categoryId: args.categoryId,
      amount: Math.round(amount * 100) / 100,
      paymentMethod: args.paymentMethod,
      ...expensePayment(args, amount),
      payee: args.payee?.trim() || undefined,
      reference: args.reference?.trim() || undefined,
      description: args.description?.trim() || undefined,
    });
    enqueue("expenses:create", args, id);
    return id;
  },
  "expenses:update"(args) {
    if (!get("expenses", args.id)) throw new Error("That expense is no longer on the list.");
    if (!Number.isFinite(args.date)) throw new Error("Choose a date.");
    if (!get("expenseCategories", args.categoryId)) throw new Error("Choose a category.");
    const amount = Number(args.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Amount must be more than zero.");
    patch("expenses", args.id, {
      date: args.date,
      categoryId: args.categoryId,
      amount: Math.round(amount * 100) / 100,
      paymentMethod: args.paymentMethod,
      ...expensePayment(args, amount),
      payee: args.payee?.trim() || undefined,
      reference: args.reference?.trim() || undefined,
      description: args.description?.trim() || undefined,
    });
    enqueue("expenses:update", args, args.id);
    return null;
  },
  "expenses:remove"(args) {
    if (!get("expenses", args.id)) return null;
    remove("expenses", args.id);
    enqueue("expenses:remove", args, null);
    return null;
  },
};
