import {
  BookOpenText,
  LayoutDashboard,
  Package,
  Landmark,
  Receipt,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  type LucideIcon,
} from "lucide-react";

export type Page = {
  path: string;
  title: string;
  description: string;
};

export type NavLink = {
  label: string;
  to: string;
};

export type NavItem =
  | {
      kind: "link";
      label: string;
      to: string;
      icon: LucideIcon;
    }
  | {
      kind: "group";
      label: string;
      icon: LucideIcon;
      children: NavLink[];
    };

export const pages: Page[] = [
  {
    path: "/dashboard",
    title: "Dashboard",
    description:
      "Today's sales, invoices, purchases, stock, and this month's profit will show here.",
  },
  {
    path: "/parties",
    title: "Parties",
    description: "Customers and vendors, and what each one owes.",
  },
  {
    path: "/products",
    title: "All Products",
    description: "Items you stock, with prices and quantity on hand.",
  },
  {
    path: "/products/adjustments",
    title: "Stock Adjustments",
    description: "Add stock for a return, or remove it for damage, expiry, or a count.",
  },
  {
    path: "/products/categories",
    title: "Categories",
    description: "Groups for products, such as paint, tools, or electrical.",
  },
  {
    path: "/products/brands",
    title: "Brands",
    description: "Brands you buy and sell.",
  },
  {
    path: "/sales/invoices",
    title: "All Invoices",
    description: "Sales invoices and what is still unpaid.",
  },
  {
    path: "/sales/invoices/new",
    title: "Create Invoice",
    description: "Make an invoice for a customer.",
  },
  {
    path: "/sales/pos",
    title: "POS",
    description: "Counter sale: pick products, take payment, and save the invoice.",
  },
  {
    path: "/sales/returns",
    title: "Sales Returns",
    description: "Products a customer brought back.",
  },
  {
    path: "/purchases",
    title: "All Purchase Orders",
    description: "Purchases from vendors.",
  },
  {
    path: "/purchases/new",
    title: "Create Purchase Order",
    description: "Record stock bought from a vendor.",
  },
  {
    path: "/purchases/payments",
    title: "Make Payment",
    description: "Record money you paid a vendor.",
  },
  {
    path: "/purchases/transactions",
    title: "Transactions",
    description: "Payments in and out.",
  },
  {
    path: "/purchases/returns",
    title: "Purchase Returns",
    description: "Stock you sent back to a vendor.",
  },
  {
    path: "/expenses",
    title: "All Expenses",
    description: "Money spent that is not a stock purchase.",
  },
  {
    path: "/expenses/categories",
    title: "Expense Categories",
    description: "Groups for expenses, such as rent, wages, or electricity.",
  },
  {
    path: "/ledgers/customers",
    title: "Customer Ledger",
    description: "A customer's account: sales, receipts, returns and running balance.",
  },
  {
    path: "/ledgers/vendors",
    title: "Vendor Ledger",
    description: "A vendor's account: purchases, payments, returns and running balance.",
  },
  {
    path: "/finance",
    title: "Finance",
    description: "Bank accounts and cash in hand.",
  },
  {
    path: "/cash",
    title: "Cash & Bank",
    description: "Cash and bank balances.",
  },
  {
    path: "/reports/sales",
    title: "Sales Reports",
    description: "Sales over a date range.",
  },
  {
    path: "/reports/purchases",
    title: "Purchase Reports",
    description: "Purchases over a date range.",
  },
  {
    path: "/reports/stock",
    title: "Stock Reports",
    description: "Quantities and stock value.",
  },
  {
    path: "/reports/financial",
    title: "Financial Reports",
    description: "Revenue, cost, expenses, and profit.",
  },
  {
    path: "/administration",
    title: "Administration",
    description: "Add the people who can sign in, and choose the one admin.",
  },
  {
    path: "/branches",
    title: "Branches",
    description: "Shops that share the same Convex database.",
  },
];

export const nav: NavItem[] = [
  { kind: "link", label: "Dashboard", to: "/dashboard", icon: LayoutDashboard },
  { kind: "link", label: "Parties", to: "/parties", icon: Users },
  {
    kind: "group",
    label: "Products",
    icon: Package,
    children: [
      { label: "All Products", to: "/products" },
      { label: "Stock Adjustments", to: "/products/adjustments" },
      { label: "Categories", to: "/products/categories" },
      { label: "Brands", to: "/products/brands" },
    ],
  },
  {
    kind: "group",
    label: "Sales",
    icon: ShoppingCart,
    children: [
      { label: "All Invoices", to: "/sales/invoices" },
      { label: "Create Invoice", to: "/sales/invoices/new" },
      { label: "POS", to: "/sales/pos" },
      { label: "Sales Returns", to: "/sales/returns" },
    ],
  },
  {
    kind: "group",
    label: "Purchases",
    icon: Truck,
    children: [
      { label: "All Purchase Orders", to: "/purchases" },
      { label: "Create Purchase Order", to: "/purchases/new" },
      { label: "Transactions", to: "/purchases/transactions" },
      { label: "Purchase Returns", to: "/purchases/returns" },
    ],
  },
  {
    kind: "group",
    label: "Expenses",
    icon: Receipt,
    children: [
      { label: "All Expenses", to: "/expenses" },
      { label: "Categories", to: "/expenses/categories" },
    ],
  },
  {
    kind: "group",
    label: "Ledgers",
    icon: BookOpenText,
    children: [
      { label: "Customer Ledger", to: "/ledgers/customers" },
      { label: "Vendor Ledger", to: "/ledgers/vendors" },
    ],
  },
  { kind: "link", label: "Finance", to: "/finance", icon: Landmark },
  { kind: "link", label: "Administration", to: "/administration", icon: Settings },
];

const workerPaths = new Set([
  "/dashboard",
  "/ledgers/customers",
  "/ledgers/vendors",
  "/parties",
  "/products",
  "/products/adjustments",
  "/products/categories",
  "/products/brands",
  "/sales/invoices/new",
  "/sales/pos",
  "/sales/returns",
  "/sales/returns/new",
  "/purchases/new",
  "/purchases/payments",
  "/purchases/returns",
  "/purchases/returns/new",
  "/expenses",
  "/expenses/categories",
]);

export function workerCanVisit(pathname: string) {
  return workerPaths.has(pathname);
}

export function navForRole(role: "admin" | "worker"): NavItem[] {
  if (role === "admin") return nav;
  const items: NavItem[] = [];
  for (const item of nav) {
    if (item.kind === "link") {
      if (workerCanVisit(item.to)) items.push(item);
      continue;
    }
    const children = item.children.filter((link) => workerCanVisit(link.to));
    if (children.length > 0) items.push({ ...item, children });
  }
  return items;
}

export function findPage(pathname: string) {
  return pages.find((page) => page.path === pathname);
}

export type Crumb = {
  label: string;
  to?: string;
};

function matchingChild(pathname: string, children: NavLink[]) {
  return children
    .filter(
      (link) => pathname === link.to || pathname.startsWith(`${link.to}/`),
    )
    .sort((a, b) => b.to.length - a.to.length)[0];
}

export function breadcrumbsFor(pathname: string, role: "admin" | "worker" = "admin"): Crumb[] {
  if (pathname === "/dashboard" || (role === "worker" && pathname === "/sales/pos")) {
    return [{ label: role === "worker" && pathname === "/sales/pos" ? "POS" : "Dashboard" }];
  }
  if (pathname === "/sales/returns/new") {
    return [
      { label: "Dashboard", to: "/dashboard" },
      { label: "Sales", to: role === "worker" ? "/sales/pos" : "/sales/invoices" },
      { label: "Sales Returns", to: "/sales/returns" },
      { label: "New return" },
    ];
  }
  if (pathname === "/purchases/returns/new") {
    return [
      { label: "Dashboard", to: "/dashboard" },
      { label: "Purchases", to: role === "worker" ? "/purchases/new" : "/purchases" },
      { label: "Purchase Returns", to: "/purchases/returns" },
      { label: "New return" },
    ];
  }

  const crumbs: Crumb[] = [{ label: "Dashboard", to: "/dashboard" }];

  for (const item of navForRole(role)) {
    if (item.kind === "link") {
      if (pathname === item.to || pathname.startsWith(`${item.to}/`)) {
        crumbs.push({ label: item.label });
        return crumbs;
      }
      continue;
    }

    const child = matchingChild(pathname, item.children);
    if (!child) continue;
    const parentTo =
      role === "worker" && item.label === "Sales"
        ? "/sales/pos"
        : role === "worker" && item.label === "Purchases"
          ? "/purchases/new"
          : item.children[0]?.to;
    crumbs.push({ label: item.label, to: parentTo });
    crumbs.push({ label: child.label });
    return crumbs;
  }

  const page = findPage(pathname);
  if (page) crumbs.push({ label: page.title });
  return crumbs;
}

// Keys that open the busiest pages from anywhere. F1, F5, F11 and F12 stay with the browser.
export const shortcuts = [
  { key: "F2", label: "POS", to: "/sales/pos" },
  { key: "F3", label: "New invoice", to: "/sales/invoices/new" },
  { key: "F4", label: "New purchase", to: "/purchases/new" },
  { key: "F6", label: "Expenses", to: "/expenses" },
  { key: "F7", label: "Customer ledger", to: "/ledgers/customers" },
  { key: "F8", label: "Vendor ledger", to: "/ledgers/vendors" },
  { key: "F9", label: "Products", to: "/products" },
];

// The shortcuts this person's menu lets them open.
export function shortcutsForRole(role: "admin" | "worker") {
  const paths = new Set<string>();
  for (const item of navForRole(role)) {
    if (item.kind === "link") paths.add(item.to);
    else for (const link of item.children) paths.add(link.to);
  }
  return shortcuts.filter((shortcut) => paths.has(shortcut.to));
}
