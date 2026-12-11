import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../../../backend/convex/_generated/api";
import { csvTemplate, parseProductCsv, type CsvProduct } from "./csv";

export function ImportProductsModal({ onClose }: { onClose: () => void }) {
  const importRows = useMutation(api.products.importRows);
  const [rows, setRows] = useState<CsvProduct[]>([]);
  const [fileName, setFileName] = useState("");
  const [parseErrors, setParseErrors] = useState<string[]>([]);
  const [result, setResult] = useState<{
    created: number;
    updated: number;
    failed: { row: number; message: string }[];
  } | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  function onFile(file: File | undefined) {
    setResult(null);
    setError("");
    setRows([]);
    setParseErrors([]);
    setFileName(file?.name ?? "");
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseProductCsv(String(reader.result ?? ""));
      setRows(parsed.rows);
      setParseErrors(parsed.errors);
    };
    reader.readAsText(file);
  }

  function downloadTemplate() {
    const blob = new Blob([csvTemplate], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "products-template.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function onImport() {
    if (rows.length === 0) {
      setError("Choose a CSV with at least one product.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const outcome = await importRows({ rows });
      setResult(outcome);
      if (outcome.failed.length === 0) onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not import this file.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-products-title"
        className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="import-products-title" className="text-lg font-semibold text-slate-900">
          Import products
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          Use a CSV with name, sku, location, category, brand, cost price, sale price, quantity,
          and reorder level. A matching SKU updates that product. A new category or brand name is
          added.
        </p>
        <button
          type="button"
          onClick={downloadTemplate}
          className="mt-3 text-sm font-medium text-blue-600 hover:text-blue-700"
        >
          Download a template
        </button>
        <label className="mt-4 block text-sm font-medium text-slate-700">
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => onFile(event.target.files?.[0])}
            className="mt-1 block w-full text-sm font-normal text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-slate-700"
          />
        </label>
        {fileName ? (
          <p className="mt-3 text-sm text-slate-600">
            {fileName}: {rows.length} product{rows.length === 1 ? "" : "s"} ready
          </p>
        ) : null}
        {parseErrors.length > 0 ? (
          <ul className="mt-3 space-y-1 text-sm text-rose-600">
            {parseErrors.slice(0, 5).map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        ) : null}
        {result ? (
          <div className="mt-3 text-sm text-slate-600">
            <p>
              Added {result.created}, updated {result.updated}.
            </p>
            {result.failed.length > 0 ? (
              <ul className="mt-2 space-y-1 text-rose-600">
                {result.failed.slice(0, 5).map((failure) => (
                  <li key={`${failure.row}-${failure.message}`}>
                    Row {failure.row}: {failure.message}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Close
          </button>
          <button
            type="button"
            disabled={saving || rows.length === 0}
            onClick={() => void onImport()}
            className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Importing..." : "Import"}
          </button>
        </div>
      </div>
    </div>
  );
}
