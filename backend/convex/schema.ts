import { defineSchema, defineTable } from "convex/server";
import { v, type GenericValidator } from "convex/values";

function doc<const Fields extends Record<string, GenericValidator>>(fields: Fields) {
  return defineTable({
    ...fields,
    updatedAt: v.optional(v.number()),
  });
}

const paymentStatus = v.union(
  v.literal("draft"),
  v.literal("unpaid"),
  v.literal("partial"),
  v.literal("paid"),
);

export default defineSchema({
  shopSettings: doc({
    shopName: v.string(),
    currency: v.string(),
  }),

  parties: doc({
    code: v.string(),
    name: v.string(),
    type: v.union(
      v.literal("customer"),
      v.literal("vendor"),
      v.literal("both"),
    ),
    phone: v.optional(v.string()),
    address: v.optional(v.string()),
    openingBalance: v.number(),
    notes: v.optional(v.string()),
    isWalkIn: v.boolean(),
    isActive: v.boolean(),
  })
    .index("by_type", ["type"])
    .index("by_code", ["code"]),

  categories: doc({
    name: v.string(),
    description: v.optional(v.string()),
  }),
  brands: doc({
    name: v.string(),
    description: v.optional(v.string()),
  }),
  units: doc({ name: v.string() }),

  products: doc({
    sku: v.string(),
    name: v.string(),
    location: v.optional(v.string()),
    categoryId: v.optional(v.id("categories")),
    brandId: v.optional(v.id("brands")),
    unitId: v.optional(v.id("units")),
    packSize: v.optional(v.number()),
    imageId: v.optional(v.id("_storage")),
    salePrice: v.number(),
    costPrice: v.number(),
    averageCost: v.number(),
    reorderLevel: v.number(),
    qtyOnHand: v.number(),
    isActive: v.boolean(),
  })
    .index("by_sku", ["sku"])
    .index("by_name", ["name"]),

  accounts: doc({
    name: v.string(),
    type: v.union(v.literal("cash"), v.literal("bank")),
    openingBalance: v.number(),
  }),

  invoices: doc({
    number: v.string(),
    customerId: v.id("parties"),
    date: v.number(),
    source: v.union(v.literal("invoice"), v.literal("pos")),
    status: paymentStatus,
    total: v.number(),
    amountPaid: v.number(),
    billingAddress: v.optional(v.string()),
    paymentMethod: v.optional(v.union(v.literal("cash"), v.literal("bank"), v.literal("transfer"))),
    bankAccount: v.optional(v.string()),
    priceList: v.optional(v.union(v.literal("retail"), v.literal("wholesale"))),
    otherCharges: v.optional(v.number()),
    discount: v.optional(v.number()),
    discountMode: v.optional(v.union(v.literal("pkr"), v.literal("percent"))),
    cashReceived: v.optional(v.number()),
    // Split payment: the part paid into bankAccount; the rest of what was paid is cash.
    bankPaid: v.optional(v.number()),
    notes: v.optional(v.string()),
    invoiceMessage: v.optional(v.string()),
  })
    .index("by_date", ["date"])
    .index("by_customer", ["customerId"]),

  invoiceLines: doc({
    invoiceId: v.id("invoices"),
    productId: v.id("products"),
    qty: v.number(),
    rate: v.number(),
    unitCost: v.number(),
    lineTotal: v.number(),
    description: v.optional(v.string()),
    discount: v.optional(v.number()),
  }).index("by_invoice", ["invoiceId"]),

  purchases: doc({
    number: v.string(),
    vendorId: v.id("parties"),
    date: v.number(),
    status: paymentStatus,
    orderStatus: v.union(v.literal("pending"), v.literal("received")),
    // True once the bill's products were added to stock (now always, whatever the order status).
    stockReceived: v.optional(v.boolean()),
    total: v.number(),
    amountPaid: v.number(),
    billingAddress: v.optional(v.string()),
    supplierMessage: v.optional(v.string()),
    memo: v.optional(v.string()),
  })
    .index("by_date", ["date"])
    .index("by_vendor", ["vendorId"]),

  purchaseLines: doc({
    purchaseId: v.id("purchases"),
    productId: v.id("products"),
    qty: v.number(),
    cost: v.number(),
    lineTotal: v.number(),
    description: v.optional(v.string()),
  }).index("by_purchase", ["purchaseId"]),

  payments: doc({
    partyId: v.id("parties"),
    accountId: v.optional(v.id("accounts")),
    direction: v.union(v.literal("in"), v.literal("out")),
    amount: v.number(),
    date: v.number(),
    invoiceId: v.optional(v.id("invoices")),
    purchaseId: v.optional(v.id("purchases")),
    note: v.optional(v.string()),
    number: v.optional(v.string()),
    method: v.optional(v.union(v.literal("cash"), v.literal("bank"), v.literal("transfer"))),
    reference: v.optional(v.string()),
    bankName: v.optional(v.string()),
    chequeDate: v.optional(v.number()),
    clearanceStatus: v.optional(v.union(v.literal("cleared"), v.literal("not_cleared"))),
  })
    .index("by_party", ["partyId"])
    .index("by_date", ["date"]),

  salesReturns: doc({
    number: v.string(),
    customerId: v.id("parties"),
    invoiceId: v.optional(v.id("invoices")),
    date: v.number(),
    total: v.number(),
    bankName: v.optional(v.string()),
    refundMethod: v.optional(
      v.union(v.literal("cash"), v.literal("transfer"), v.literal("credit")),
    ),
    notes: v.optional(v.string()),
  }).index("by_customer", ["customerId"]),

  salesReturnLines: doc({
    salesReturnId: v.id("salesReturns"),
    productId: v.id("products"),
    qty: v.number(),
    rate: v.number(),
    unitCost: v.number(),
    lineTotal: v.number(),
    reason: v.optional(v.string()),
  }).index("by_return", ["salesReturnId"]),

  purchaseReturns: doc({
    number: v.string(),
    vendorId: v.id("parties"),
    purchaseId: v.optional(v.id("purchases")),
    date: v.number(),
    total: v.number(),
    bankName: v.optional(v.string()),
    refundMethod: v.optional(
      v.union(v.literal("cash"), v.literal("bank"), v.literal("transfer"), v.literal("credit")),
    ),
    notes: v.optional(v.string()),
  }).index("by_vendor", ["vendorId"]),

  purchaseReturnLines: doc({
    purchaseReturnId: v.id("purchaseReturns"),
    productId: v.id("products"),
    qty: v.number(),
    cost: v.number(),
    lineTotal: v.number(),
    reason: v.optional(v.string()),
    deduct: v.optional(v.boolean()),
  }).index("by_return", ["purchaseReturnId"]),

  stockMovements: doc({
    productId: v.id("products"),
    date: v.number(),
    qtyDelta: v.number(),
    unitCost: v.number(),
    reason: v.union(
      v.literal("purchase"),
      v.literal("sale"),
      v.literal("adjustment"),
      v.literal("sales_return"),
      v.literal("purchase_return"),
    ),
    sourceId: v.string(),
    note: v.optional(v.string()),
  }).index("by_product", ["productId"]),

  stockAdjustments: doc({
    number: v.string(),
    date: v.number(),
    reason: v.union(
      v.literal("damage"),
      v.literal("count"),
      v.literal("expiry"),
      v.literal("return"),
      v.literal("loss"),
      v.literal("found"),
      v.literal("other"),
    ),
    reference: v.optional(v.string()),
    notes: v.optional(v.string()),
  }).index("by_date", ["date"]),

  stockAdjustmentLines: doc({
    adjustmentId: v.id("stockAdjustments"),
    productId: v.id("products"),
    direction: v.union(v.literal("in"), v.literal("out")),
    qty: v.number(),
    qtyBefore: v.number(),
  })
    .index("by_adjustment", ["adjustmentId"])
    .index("by_product", ["productId"]),

  expenseCategories: doc({
    name: v.string(),
  }),

  expenses: doc({
    date: v.number(),
    categoryId: v.id("expenseCategories"),
    amount: v.number(),
    paymentMethod: v.union(v.literal("cash"), v.literal("bank")),
    bankName: v.optional(v.string()),
    payee: v.optional(v.string()),
    reference: v.optional(v.string()),
    description: v.optional(v.string()),
  })
    .index("by_date", ["date"])
    .index("by_category", ["categoryId"]),

  users: doc({
    name: v.string(),
    email: v.string(),
    passwordHash: v.string(),
    role: v.union(v.literal("admin"), v.literal("worker")),
  }).index("by_email", ["email"]),

  bankAccounts: doc({
    bankName: v.string(),
    accountTitle: v.optional(v.string()),
    accountNumber: v.optional(v.string()),
    openingBalance: v.number(),
    asOfDate: v.number(),
  }),

  financeMoves: doc({
    date: v.number(),
    kind: v.union(
      v.literal("cash_adjust"),
      v.literal("bank_adjust"),
      v.literal("bank_to_cash"),
      v.literal("cash_to_bank"),
      v.literal("bank_to_bank"),
    ),
    direction: v.optional(v.union(v.literal("in"), v.literal("out"))),
    amount: v.number(),
    // "unassigned" is bank money that is not in a named account.
    accountId: v.optional(v.union(v.id("bankAccounts"), v.literal("unassigned"))),
    counterAccountId: v.optional(v.union(v.id("bankAccounts"), v.literal("unassigned"))),
    description: v.optional(v.string()),
  }).index("by_account", ["accountId"]),

  cashBooks: doc({
    openingAmount: v.number(),
    asOfDate: v.number(),
  }),

  // Reconciliation tick and remark for one row of a party ledger. The ledger itself is worked
  // out from invoices, payments, purchases and returns; only these marks are stored.
  ledgerMarks: doc({
    partyId: v.id("parties"),
    side: v.union(v.literal("customer"), v.literal("vendor")),
    sourceType: v.string(),
    sourceId: v.string(),
    // Which row of the source: "" for the document itself, "paid"/"paid-bank" for money taken
    // with an invoice or bill, "refund" for the refund row of a return.
    part: v.string(),
    reconciled: v.boolean(),
    remark: v.optional(v.string()),
  })
    .index("by_party", ["partyId"])
    .index("by_source", ["sourceType", "sourceId"]),
});
