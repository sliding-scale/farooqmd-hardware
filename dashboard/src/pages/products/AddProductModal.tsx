import { api, authHeader, useQuery, useMutation } from "../../lib/localApi";
import { Image as ImageIcon, Pencil, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { errorMessage } from "../sales/format";

type Step = "info" | "pricing";

const genericUnits = ["Piece", "Box", "Kg", "Meter"];

const fieldClass =
  "mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm font-normal text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400";

export function AddProductModal({ onClose }: { onClose: () => void }) {
  const categories = useQuery(api.categories.list);
  const brands = useQuery(api.brands.list);
  const nextCode = useQuery(api.products.suggestSku);
  const create = useMutation(api.products.create);
  const generateUploadUrl = useMutation(api.products.generateUploadUrl);
  const [step, setStep] = useState<Step>("info");
  const [name, setName] = useState("");
  const [qty, setQty] = useState("0");
  const [categoryId, setCategoryId] = useState("");
  const [brandId, setBrandId] = useState("");
  const [unit, setUnit] = useState("");
  const [packSize, setPackSize] = useState("1");
  const [costPrice, setCostPrice] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function chooseImage(next: File | null) {
    setFile(next);
    setPreview((current) => {
      if (current) URL.revokeObjectURL(current);
      return next ? URL.createObjectURL(next) : "";
    });
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const infoReady =
    name.trim().length > 0 &&
    categoryId.length > 0 &&
    Number.isFinite(Number(qty)) &&
    Number(qty) >= 0 &&
    Number.isFinite(Number(packSize)) &&
    Number(packSize) > 0;

  function goToPricing() {
    if (!name.trim()) {
      setError("Enter a name.");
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
      let imageId: Id<"_storage"> | undefined;
      if (file) {
        const uploadUrl = await generateUploadUrl();
        const response = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": file.type || "application/octet-stream", ...authHeader() },
          body: file,
        });
        if (!response.ok) throw new Error("Could not upload the image.");
        const body = (await response.json()) as { storageId: Id<"_storage"> };
        imageId = body.storageId;
      }
      await create({
        name,
        categoryId: categoryId as Id<"categories">,
        brandId: brandId ? (brandId as Id<"brands">) : undefined,
        unit: unit || undefined,
        packSize: Number(packSize),
        qty: Number(qty),
        costPrice: cost,
        salePrice: sale,
        imageId,
      });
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
          <div className="mt-5">
            <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-4">
            <div className="space-y-4">
              <label className="block text-sm font-medium text-slate-800">
                Name<span className="text-rose-500">*</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Item name"
                  className={fieldClass}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm font-medium text-slate-800">
                  Product Code
                  <input
                    value={nextCode ?? ""}
                    readOnly
                    tabIndex={-1}
                    placeholder="Assigning…"
                    className={`${fieldClass} cursor-default bg-slate-50 text-slate-600`}
                  />
                  <span className="mt-1 block text-xs font-normal text-slate-400">
                    Assigned automatically.
                  </span>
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
            </div>
            <div className="flex flex-col items-center rounded-xl border border-slate-200 px-3 py-3">
              <div className="flex size-24 items-center justify-center overflow-hidden rounded-lg bg-slate-200 text-slate-500">
                {preview ? (
                  <img src={preview} alt="" className="size-full object-cover" />
                ) : (
                  <span className="flex flex-col items-center gap-1 text-xs">
                    <ImageIcon className="size-6" />
                    Image
                  </span>
                )}
              </div>
              <div className="mt-2 flex items-center gap-2 text-slate-500">
                <label className="cursor-pointer rounded p-1 hover:bg-slate-100">
                  <span className="sr-only">Choose image</span>
                  <Pencil className="size-4" />
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(event) => chooseImage(event.target.files?.[0] ?? null)}
                  />
                </label>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  aria-label="Remove image"
                  onClick={() => chooseImage(null)}
                  className="rounded p-1 hover:bg-slate-100"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4">
            <label className="block text-sm font-medium text-slate-800">
              Category<span className="text-rose-500">*</span>
              <select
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
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Brand
              <select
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
              </select>
            </label>
            <label className="block text-sm font-medium text-slate-800">
              Unit of Measure
              <select
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
                className={fieldClass}
              >
                <option value="">None</option>
                {genericUnits.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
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
