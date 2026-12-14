import { api, useQuery } from "../../lib/localApi";
import { useAuth } from "../../lib/auth";
import { FileText, Loader2, Search, Users, Package } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { formatMoney } from "../../lib/money";
import { partyTypeLabel, type PartyType } from "../../pages/parties/partyTypes";

const pageSize = 4;

type Lookup = {
  parties: {
    id: Id<"parties">;
    name: string;
    code: string;
    type: PartyType;
    phone: string;
  }[];
  products: {
    id: Id<"products">;
    name: string;
    sku: string;
    salePrice: number;
  }[];
  invoices: {
    id: Id<"invoices">;
    number: string;
    total: number;
    customerName: string;
  }[];
  hasMore: boolean;
};

export function GlobalSearch() {
  const { user } = useAuth();
  const showInvoices = user.role === "admin";
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState("");
  const [debounced, setDebounced] = useState("");
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(pageSize);
  const [limitTerm, setLimitTerm] = useState(debounced);
  const [cached, setCached] = useState<{ key: string; data: Lookup } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value.trim()), 280);
    return () => window.clearTimeout(timer);
  }, [value]);

  if (limitTerm !== debounced) {
    setLimitTerm(debounced);
    setLimit(pageSize);
  }
  const activeLimit = limitTerm === debounced ? limit : pageSize;

  const results = useQuery(
    api.search.lookup,
    debounced ? { term: debounced, limit: activeLimit } : "skip",
  );

  const resultKey = results ? `${debounced}:${activeLimit}` : "";
  if (!debounced && cached) {
    setCached(null);
  } else if (results && cached?.key !== resultKey) {
    setCached({ key: resultKey, data: results });
  }
  const shown = !debounced ? null : (results ?? cached?.data ?? null);

  useEffect(() => {
    function onPointer(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("mousedown", onPointer);
    return () => window.removeEventListener("mousedown", onPointer);
  }, []);

  const term = value.trim();
  const waiting = term.length > 0 && (term !== debounced || results === undefined);
  const visible = open && term.length > 0;
  const invoices = showInvoices ? (shown?.invoices ?? []) : [];
  const hasResults =
    shown !== null &&
    (shown.parties.length > 0 || shown.products.length > 0 || invoices.length > 0);
  const canLoadMore = shown?.hasMore ?? false;

  function openResult(path: string, state?: { partyId: Id<"parties"> }) {
    setOpen(false);
    setValue("");
    navigate(path, state ? { state } : undefined);
  }

  return (
    <div ref={rootRef} className="relative w-full">
      <label className="relative block">
        <span className="sr-only">Search</span>
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-slate-400" />
        <input
          type="search"
          value={value}
          placeholder={showInvoices ? "Search products, invoices, parties" : "Search products and parties"}
          onChange={(event) => {
            setValue(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
          className="h-9 w-full rounded-full border border-slate-200 bg-slate-50 pr-4 pl-10 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-300 focus:bg-white"
        />
      </label>
      {visible ? (
        <div className="search-dropdown absolute top-[calc(100%+8px)] right-0 left-0 z-30 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:left-auto sm:w-[22rem]">
          {waiting ? (
            <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 text-xs text-slate-500">
              <Loader2 className="size-3.5 animate-spin" />
              Searching
            </div>
          ) : null}
          {!shown && waiting ? <LoadingRows /> : null}
          {shown && !hasResults && !waiting ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              No matches for “{debounced}”
            </p>
          ) : null}
          {shown && hasResults ? (
            <div className={waiting ? "opacity-70 transition-opacity duration-200" : "opacity-100 transition-opacity duration-200"}>
              <ResultGroup title="Parties" icon={<Users className="size-3.5" />}>
                {shown.parties.map((party) => (
                  <button
                    key={party.id}
                    type="button"
                    onClick={() => openResult("/parties", { partyId: party.id })}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <span>
                      <span className="block text-sm font-medium text-slate-800">
                        {party.name}
                      </span>
                      <span className="block text-xs text-slate-400">
                        {party.code}
                        {party.phone ? ` · ${party.phone}` : ""}
                      </span>
                    </span>
                    <span className="text-xs text-slate-500">
                      {partyTypeLabel[party.type]}
                    </span>
                  </button>
                ))}
              </ResultGroup>
              <ResultGroup title="Products" icon={<Package className="size-3.5" />}>
                {shown.products.map((product) => (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => openResult("/products")}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <span>
                      <span className="block text-sm font-medium text-slate-800">
                        {product.name}
                      </span>
                      <span className="block text-xs text-slate-400">{product.sku}</span>
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatMoney(product.salePrice)}
                    </span>
                  </button>
                ))}
              </ResultGroup>
              <ResultGroup title="Invoices" icon={<FileText className="size-3.5" />}>
                {invoices.map((invoice) => (
                  <button
                    key={invoice.id}
                    type="button"
                    onClick={() => openResult("/sales/invoices")}
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <span>
                      <span className="block text-sm font-medium text-slate-800">
                        {invoice.number}
                      </span>
                      <span className="block text-xs text-slate-400">
                        {invoice.customerName}
                      </span>
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatMoney(invoice.total)}
                    </span>
                  </button>
                ))}
              </ResultGroup>
              {canLoadMore ? (
                <button
                  type="button"
                  onClick={() => setLimit((current) => current + pageSize)}
                  className="flex w-full items-center justify-center gap-2 border-t border-slate-100 px-3 py-2 text-sm font-medium text-blue-600 hover:bg-slate-50"
                >
                  {waiting ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  Show more
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function ResultGroup({
  title,
  icon,
  children,
}: {
  title: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  const items = Array.isArray(children) ? children : [children];
  if (items.length === 0 || items.every((item) => item == null || item === false)) {
    return null;
  }
  return (
    <section className="border-b border-slate-100 last:border-b-0">
      <h3 className="flex items-center gap-1.5 px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

function LoadingRows() {
  return (
    <div className="space-y-2 p-3">
      <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}
