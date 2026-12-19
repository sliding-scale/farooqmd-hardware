import { SlideTable } from "../components/SlideTable";
import { api, useQuery, useMutation } from "../lib/localApi";
import { useAuth } from "../lib/auth";
import { Box, Layers, Pencil, Search, Trash2, TrendingUp, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatMoney } from "../lib/money";
import { errorMessage } from "./sales/format";
import { AddProductModal } from "./products/AddProductModal";
import { ImportProductsModal } from "./products/ImportProductsModal";
import { ProductEditModal, type ProductDraft } from "./products/ProductEditModal";
import { Select } from "../components/Select";

type StockFilter = "all" | "low";

function formatQty(value: number) {
  return new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 }).format(value);
}

function matchesQuery(product: ProductDraft, query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [product.name, product.sku, product.location ?? ""].some((value) =>
    value.toLowerCase().includes(needle),
  );
}

export function ProductsPage() {
  const { user } = useAuth();
  const showCost = user.role === "admin";
  const products = useQuery(api.products.list);
  const categories = useQuery(api.categories.list);
  const brands = useQuery(api.brands.list);
  const removeProduct = useMutation(api.products.remove);
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("all");
  const [brandId, setBrandId] = useState("all");
  const [stockFilter, setStockFilter] = useState<StockFilter>("all");
  const [editing, setEditing] = useState<ProductDraft | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<ProductDraft | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  const categoryName = new Map((categories ?? []).map((category) => [category._id, category.name]));
  const brandName = new Map((brands ?? []).map((brand) => [brand._id, brand.name]));
  const rows = (products ?? [])
    .filter((product) => {
      if (categoryId !== "all" && product.categoryId !== categoryId) return false;
      if (brandId !== "all" && product.brandId !== brandId) return false;
      if (stockFilter === "low" && product.qtyOnHand > product.reorderLevel) return false;
      return matchesQuery(product, query);
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const totalStock = rows.reduce((sum, product) => sum + product.qtyOnHand, 0);
  const stockValue = rows.reduce(
    (sum, product) => sum + product.qtyOnHand * product.costPrice,
    0,
  );
  const loading = products === undefined || categories === undefined || brands === undefined;

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await removeProduct({ id: pendingDelete._id });
      setPendingDelete(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not delete this product."));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">All Products</h1>
          <p className="mt-1 text-sm text-slate-500">Manage your products.</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => setImporting(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="size-4" />
            Import
          </button>
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            Add
          </button>
        </div>
      </div>

      <div className={`mt-5 grid gap-3 ${showCost ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <Summary
          label="Total Items"
          value={loading ? "—" : formatQty(rows.length)}
          card="bg-blue-50"
          iconClass="bg-blue-100 text-blue-600"
          icon={<Box className="size-5" />}
        />
        <Summary
          label="Total Stock"
          value={loading ? "—" : formatQty(totalStock)}
          card="bg-amber-50"
          iconClass="bg-amber-100 text-amber-600"
          icon={<Layers className="size-5" />}
        />
        {showCost ? (
          <Summary
            label="Stock Value"
            value={loading ? "—" : formatMoney(stockValue)}
            card="bg-emerald-50"
            iconClass="bg-emerald-100 text-emerald-600"
            icon={<TrendingUp className="size-5" />}
          />
        ) : null}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <label className="relative block min-w-56 flex-1">
          <span className="sr-only">Search products</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, SKU, or location"
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-3 pl-9 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
          />
        </label>
        <Select
          aria-label="Filter by category"
          value={categoryId}
          onChange={(event) => setCategoryId(event.target.value)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All categories</option>
          {(categories ?? [])
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((category) => (
              <option key={category._id} value={category._id}>
                {category.name}
              </option>
            ))}
        </Select>
        <Select
          aria-label="Filter by brand"
          value={brandId}
          onChange={(event) => setBrandId(event.target.value)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All brands</option>
          {(brands ?? [])
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((brand) => (
              <option key={brand._id} value={brand._id}>
                {brand.name}
              </option>
            ))}
        </Select>
        <Select
          aria-label="Filter by stock"
          value={stockFilter}
          onChange={(event) => setStockFilter(event.target.value as StockFilter)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700"
        >
          <option value="all">All stock</option>
          <option value="low">Low stock</option>
        </Select>
      </div>

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">SKU</th>
                <th className="px-4 py-3 font-medium">Location</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Brand</th>
                {showCost ? <th className="px-4 py-3 text-right font-medium">Cost</th> : null}
                <th className="px-4 py-3 text-right font-medium">Sale</th>
                <th className="px-4 py-3 text-right font-medium">Stock</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={showCost ? 9 : 8} className="px-4 py-10 text-center text-slate-500">
                    Loading products...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={showCost ? 9 : 8} className="px-4 py-10 text-center text-slate-500">
                    {products.length === 0
                      ? "No products yet. Import a CSV to add them."
                      : "No products match these filters."}
                  </td>
                </tr>
              ) : (
                rows.map((product) => {
                  const low = product.qtyOnHand <= product.reorderLevel;
                  return (
                    <tr key={product._id} className="border-t border-slate-100">
                      <td className="px-4 py-3 font-medium text-slate-800">{product.name}</td>
                      <td className="px-4 py-3 text-slate-600">{product.sku}</td>
                      <td className="px-4 py-3 text-slate-600">{product.location || "—"}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {(product.categoryId && categoryName.get(product.categoryId)) || "—"}
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {(product.brandId && brandName.get(product.brandId)) || "—"}
                      </td>
                      {showCost ? (
                        <td className="px-4 py-3 text-right text-slate-700">
                          {formatMoney(product.costPrice)}
                        </td>
                      ) : null}
                      <td className="px-4 py-3 text-right text-slate-700">
                        {formatMoney(product.salePrice)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <span className={low ? "font-medium text-amber-700" : "text-slate-700"}>
                          {formatQty(product.qtyOnHand)}
                        </span>
                        {low ? (
                          <span className="ml-2 inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                            Low
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Edit ${product.name}`}
                            onClick={() => setEditing(product)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                          >
                            <Pencil className="size-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${product.name}`}
                            onClick={() => {
                              setDeleteError("");
                              setPendingDelete(product);
                            }}
                            className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </SlideTable>
      </div>

      {editing && categories && brands ? (
        <ProductEditModal
          key={editing._id}
          product={editing}
          categories={categories}
          brands={brands}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {adding ? <AddProductModal onClose={() => setAdding(false)} /> : null}
      {importing ? <ImportProductsModal onClose={() => setImporting(false)} /> : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-product-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-product-title" className="text-lg font-semibold text-slate-900">
              Delete {pendingDelete.name}?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              {pendingDelete.sku} will be removed from the product list.
            </p>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Summary({
  label,
  value,
  card,
  iconClass,
  icon,
}: {
  label: string;
  value: string;
  card: string;
  iconClass: string;
  icon: ReactNode;
}) {
  return (
    <div className={`flex items-center gap-3 rounded-2xl px-4 py-3 ${card}`}>
      <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
        {icon}
      </span>
      <div>
        <p className="text-sm text-slate-500">{label}</p>
        <p className="text-xl font-semibold text-slate-900">{value}</p>
      </div>
    </div>
  );
}
