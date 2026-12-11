import {
  BarChart3,
  Landmark,
  LayoutDashboard,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Store,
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
    description: "Increase or decrease stock when a count does not match.",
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
    path: "/products/units",
    title: "Units",
    description: "How products are counted, such as piece, box, foot, or bag.",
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
    path: "/sales/payments",
    title: "Receive Payment",
    description: "Record money a customer paid.",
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
    title: "Expenses",
    description: "Costs that are not purchases of stock.",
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
    description: "Staff who can use this shop PC.",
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
      { label: "Units", to: "/products/units" },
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
      { label: "Receive Payment", to: "/sales/payments" },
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
      { label: "Make Payment", to: "/purchases/payments" },
      { label: "Transactions", to: "/purchases/transactions" },
      { label: "Purchase Returns", to: "/purchases/returns" },
    ],
  },
  { kind: "link", label: "Expenses", to: "/expenses", icon: Receipt },
  { kind: "link", label: "Cash & Bank", to: "/cash", icon: Landmark },
  {
    kind: "group",
    label: "Reports",
    icon: BarChart3,
    children: [
      { label: "Sales Reports", to: "/reports/sales" },
      { label: "Purchase Reports", to: "/reports/purchases" },
      { label: "Stock Reports", to: "/reports/stock" },
      { label: "Financial Reports", to: "/reports/financial" },
    ],
  },
  { kind: "link", label: "Administration", to: "/administration", icon: Settings },
  { kind: "link", label: "Branches", to: "/branches", icon: Store },
];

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

export function breadcrumbsFor(pathname: string): Crumb[] {
  if (pathname === "/dashboard") return [{ label: "Dashboard" }];

  const crumbs: Crumb[] = [{ label: "Dashboard", to: "/dashboard" }];

  for (const item of nav) {
    if (item.kind === "link") {
      if (pathname === item.to || pathname.startsWith(`${item.to}/`)) {
        crumbs.push({ label: item.label });
        return crumbs;
      }
      continue;
    }

    const child = matchingChild(pathname, item.children);
    if (!child) continue;
    crumbs.push({ label: item.label, to: item.children[0]?.to });
    crumbs.push({ label: child.label });
    return crumbs;
  }

  const page = findPage(pathname);
  if (page) crumbs.push({ label: page.title });
  return crumbs;
}
