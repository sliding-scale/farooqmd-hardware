import { api, useMutation } from "../../lib/localApi";
import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { errorMessage } from "../sales/format";
import { Select } from "../../components/Select";

export type ProductDraft = {
  _id: Id<"products">;
  name: string;
  sku: string;
  location?: string;
  categoryId?: Id<"categories">;
  brandId?: Id<"brands">;
  costPrice: number;
  salePrice: number;
  reorderLevel: number;
  qtyOnHand: number;
};

type Named = { _id: string; name: string };

export function ProductEditModal({
  product,
  categories,
  brands,
  onClose,
}: {
  product: ProductDraft;
  categories: Named[];
  brands: Named[];
  onClose: () => void;
}) {
  const update = useMutation(api.products.update);
  const navigate = useNavigate();
  const [name, setName] = useState(product.name);
  const [sku, setSku] = useState(product.sku);
  const [location, setLocation] = useState(product.location ?? "");
  const [categoryId, setCategoryId] = useState(product.categoryId ?? "");
  const [brandId, setBrandId] = useState(product.brandId ?? "");
  const [costPrice, setCostPrice] = useState(String(product.costPrice));
  const [salePrice, setSalePrice] = useState(String(product.salePrice));
  const [reorderLevel, setReorderLevel] = useState(String(product.reorderLevel));
  const [addStock, setAddStock] = useState("0");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const added = Number(addStock || 0);
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    if (!sku.trim()) {
      setError("Enter a SKU.");
      return;
    }
    if (![costPrice, salePrice, reorderLevel, addStock].every((value) => Number.isFinite(Number(value)))) {
      setError("Prices and quantities need to be numbers.");
      return;
    }
    if (added < 0) {
      setError("Stock to add must be zero or more.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      await update({
        id: product._id,
        name,
        sku,
        location,
        categoryId: categoryId ? (categoryId as Id<"categories">) : undefined,
        brandId: brandId ? (brandId as Id<"brands">) : undefined,
        costPrice: Number(costPrice),
        salePrice: Number(salePrice),
        reorderLevel: Number(reorderLevel),
        addStock: added,
      });
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this product."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-product-title"
        onSubmit={(event) => void onSubmit(event)}
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="edit-product-title" className="text-lg font-semibold text-slate-900">
          Edit {product.name}
        </h2>
        <p className="mt-1 text-sm text-slate-500">On hand now: {product.qtyOnHand}</p>
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700 sm:col-span-2">
            Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            SKU
            <input
              value={sku}
              onChange={(event) => setSku(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Location
            <input
              value={location}
              onChange={(event) => setLocation(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Category
            <Select
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal outline-none focus:border-blue-400"
            >
              <option value="">None</option>
              {categories.map((category) => (
                <option key={category._id} value={category._id}>
                  {category.name}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate("/products/categories", { state: { add: true } });
              }}
              className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              Add Category
            </button>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Brand
            <Select
              value={brandId}
              onChange={(event) => setBrandId(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal outline-none focus:border-blue-400"
            >
              <option value="">None</option>
              {brands.map((brand) => (
                <option key={brand._id} value={brand._id}>
                  {brand.name}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate("/products/brands", { state: { add: true } });
              }}
              className="mt-1 text-xs font-medium text-blue-600 hover:text-blue-700"
            >
              Add Brand
            </button>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Cost price
            <input
              type="number"
              min="0"
              step="0.01"
              value={costPrice}
              onChange={(event) => setCostPrice(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Sale price
            <input
              type="number"
              min="0"
              step="0.01"
              value={salePrice}
              onChange={(event) => setSalePrice(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Reorder level
            <input
              type="number"
              min="0"
              step="any"
              value={reorderLevel}
              onChange={(event) => setReorderLevel(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Add stock
            <input
              type="number"
              min="0"
              step="any"
              value={addStock}
              onChange={(event) => setAddStock(event.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal outline-none focus:border-blue-400"
            />
          </label>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Add stock increases the quantity on hand when you save.
        </p>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}
