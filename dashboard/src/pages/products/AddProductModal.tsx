import { api, useQuery, useMutation } from "../../lib/localApi";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { errorMessage } from "../sales/format";
import { InlineAddName } from "../../components/InlineAddName";
import { Select } from "../../components/Select";

type Step = "info" | "pricing";

const genericUnits = ["Piece", "Box", "Kg", "Meter"];

const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400";

export function AddProductModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  // Called with the new product's id after it is saved, before the modal closes.
  onCreated?: (productId: Id<"products">) => void;
}) {
  const categories = useQuery(api.categories.list);
  const brands = useQuery(api.brands.list);
  const units = useQuery(api.units.list);
  const nextCode = useQuery(api.products.suggestSku);
  const create = useMutation(api.products.create);
  const createCategory = useMutation(api.categories.create);
  const createBrand = useMutation(api.brands.create);
  const createUnit = useMutation(api.units.create);
  const [step, setStep] = useState<Step>("info");
  const [name, setName] = useState("");
  const [sku, setSku] = useState("");
  const [skuTouched, setSkuTouched] = useState(false);
  const [qty, setQty] = useState("0");
  const [reorderLevel, setReorderLevel] = useState("0");
  const [categoryId, setCategoryId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [unit, setUnit] = useState("");
  const [packSize, setPackSize] = useState("1");
  const [costPrice, setCostPrice] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // The built-in units first, then any the shop has added, without repeats.
  const addedUnits = (units ?? [])
    .map((row) => row.name)
    .filter((added) => !genericUnits.some((name) => name.toLowerCase() === added.toLowerCase()))
    .sort((a, b) => a.localeCompare(b));
  const unitOptions = [...genericUnits, ...new Set(addedUnits)];
  if (unit && !unitOptions.includes(unit)) unitOptions.push(unit);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  useEffect(() => {
    if (nextCode && !skuTouched) setSku(nextCode);
  }, [nextCode, skuTouched]);

  async function addCategory(newName: string) {
    const id = await createCategory({ name: newName, description: "" });
    setCategoryId(id);
  }

  async function addBrand(newName: string) {
    const id = await createBrand({ name: newName, description: "" });
    setBrandId(id);
  }

  async function addUnit(newName: string) {
    const match = unitOptions.find((option) => option.toLowerCase() === newName.toLowerCase());
    if (match) {
      setUnit(match);
      return;
    }
    await createUnit({ name: newName });
    setUnit(newName);
  }

  const infoReady =
    name.trim().length > 0 &&
    sku.trim().length > 0 &&
    categoryId.length > 0 &&
    Number.isFinite(Number(qty)) &&
    Number(qty) >= 0 &&
    reorderLevel.trim() !== "" &&
    Number.isFinite(Number(reorderLevel)) &&
    Number(reorderLevel) >= 0 &&
    Number.isFinite(Number(packSize)) &&
    Number(packSize) > 0;

  function goToPricing() {
    if (!name.trim()) {
      setError("Enter a name.");
      return;
    }
    if (!sku.trim()) {
      setError("Enter a product code.");
      return;
    }
    if (!categoryId) {
      setError("Choose a category.");
      return;
    }
    if (!Number.isFinite(Number(qty)) || Number(qty) < 0) {
      setError("Enter an initial quantity.");
      return;
    }
    if (
      reorderLevel.trim() === "" ||
      !Number.isFinite(Number(reorderLevel)) ||
      Number(reorderLevel) < 0
    ) {
      setError("Low stock level must be zero or more.");
      return;
    }
    if (!Number.isFinite(Number(packSize)) || Number(packSize) <= 0) {
      setError("Pack size must be more than zero.");
      return;
    }
    setError("");
    setStep("pricing");
  }

  async function onSave() {
    const cost = Number(costPrice || 0);
    const sale = Number(salePrice || 0);
    if (!Number.isFinite(cost) || cost < 0 || !Number.isFinite(sale) || sale < 0) {
      setError("Prices must be zero or more.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const productId = await create({
        name,
        sku: sku.trim(),
        categoryId: categoryId as Id<"categories">,
        brandId: brandId ? (brandId as Id<"brands">) : undefined,
        unit: unit || undefined,
        packSize: Number(packSize),
        qty: Number(qty),
        reorderLevel: Number(reorderLevel),
        costPrice: cost,
        salePrice: sale,
      });
      onCreated?.(productId as Id<"products">);
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this product."));
    } finally {
      setSaving(false);
    }
  }

  const sortedCategories = [...(categories ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const sortedBrands = [...(brands ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-product-title"
        className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="add-product-title" className="text-xl font-semibold text-slate-900">
              Add product
            </h2>
            <p className="mt-1 text-sm text-slate-500">Provide product details.</p>
          </div>
          <button
            type="button"
            aria-label="Close"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setStep("info")}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${
              step === "info" ? "bg-white text-slate-900 shadow-sm" : "text-slate-400"
            }`}
          >
            Basic Info
          </button>
          <button
            type="button"
            onClick={() => {
              if (infoReady) goToPricing();
            }}
            className={`rounded-lg px-3 py-2 text-sm font-medium ${
              step === "pricing" ? "bg-white text-slate-900 shadow-sm" : "text-slate-400"
            }`}
          >
            Pricing
          </button>
        </div>

        {step === "info" ? (
          <div className="mt-5 space-y-4">
            <label className="block text-sm font-medium text-slate-800">
              Name<span className="text-rose-500">*</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Item name"
                className={fieldClass}
              />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block text-sm font-medium text-slate-800">
                Product Code<span className="text-rose-500">*</span>
                <input
                  value={sku}
                  onChange={(event) => {
                    setSkuTouched(true);
                    setSku(event.target.value);
                  }}
                  placeholder="Product code"
                  className={fieldClass}
                />
              </label>
              <label className="block text-sm font-medium text-slate-800">
                Initial Qty<span className="text-rose-500">*</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={qty}
                  onChange={(event) => setQty(event.target.value)}
                  className={fieldClass}
                />
              </label>
            </div>
            <label className="block text-sm font-medium text-slate-800">
              Low Stock Alert At<span className="text-rose-500">*</span>
              <input
                type="number"
                min="0"
                step="any"
                value={reorderLevel}
                onChange={(event) => setReorderLevel(event.target.value)}
                placeholder="e.g. 10"
                className={fieldClass}
              />
              <span className="mt-1 block text-xs font-normal text-slate-500">
                The product is marked as low stock when its quantity reaches this number or below.
              </span>
            </label>
            <div className="grid grid-cols-2 gap-4">
            <label className="block text-sm font-medium text-slate-800">
              Category<span className="text-rose-500">*</span>
              <Select
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
                className={fieldClass}
              >
                <option value="">Select category</option>
                {sortedCategories.map((category) => (
                  <option key={category._id} value={category._id}>
                    {category.name}
                  </option>
                ))}
              </Select>
              <InlineAddName label="Add Category" placeholder="Category name" onCreate={addCategory} />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Brand
              <Select
                value={brandId}
                onChange={(event) => setBrandId(event.target.value)}
                className={fieldClass}
              >
                <option value="">None</option>
                {sortedBrands.map((brand) => (
                  <option key={brand._id} value={brand._id}>
                    {brand.name}
                  </option>
                ))}
              </Select>
              <InlineAddName label="Add Brand" placeholder="Brand name" onCreate={addBrand} />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Unit of Measure
              <Select
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
                className={fieldClass}
              >
                <option value="">None</option>
                {unitOptions.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </Select>
              <InlineAddName label="Add Unit of Measure" placeholder="Unit name" onCreate={addUnit} />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Pack Size
              <input
                type="number"
                min="0.01"
                step="any"
                value={packSize}
                onChange={(event) => setPackSize(event.target.value)}
                className={fieldClass}
              />
            </label>
            </div>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-800">
              Cost price
              <input
                type="number"
                min="0"
                step="0.01"
                value={costPrice}
                onChange={(event) => setCostPrice(event.target.value)}
                placeholder="0"
                className={fieldClass}
              />
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Sell price
              <input
                type="number"
                min="0"
                step="0.01"
                value={salePrice}
                onChange={(event) => setSalePrice(event.target.value)}
                placeholder="0"
                className={fieldClass}
              />
            </label>
          </div>
        )}

        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}

        <div className="mt-6 flex items-center justify-between">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg bg-red-600 px-5 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
          >
            Cancel
          </button>
          {step === "info" ? (
            <button
              type="button"
              disabled={!infoReady}
              onClick={goToPricing}
              className="rounded-lg bg-slate-500 px-5 py-2 text-sm font-medium text-white hover:bg-slate-600 disabled:bg-slate-300 disabled:text-slate-500"
            >
              Next
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave()}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
