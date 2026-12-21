import { ChevronDown, Search } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { focusNext } from "../lib/keyboardNav";

export type SearchOption = {
  _id: string;
  name: string;
  // Shown on the right of the row (a SKU, a phone number) and searched too.
  hint?: string;
  // Searched but not shown (a party code, an address).
  keywords?: string;
};

type Spot = {
  left: number;
  top: number;
  width: number;
  maxHeight: number;
  above: boolean;
};

// A dropdown with a search box. The list is drawn with fixed positioning so a
// table that scrolls or clips its overflow does not cut it off.
export function SearchSelect({
  value,
  options,
  onChange,
  placeholder = "Select...",
  searchPlaceholder = "Search...",
  emptyText = "Nothing matches.",
  ariaLabel,
  disabled = false,
  className = "h-9 w-full min-w-40 px-2",
}: {
  value: string;
  options: SearchOption[];
  onChange: (id: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [spot, setSpot] = useState<Spot | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const selected = options.find((option) => option._id === value);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length
    ? options.filter((option) => {
        const text =
          `${option.name} ${option.hint ?? ""} ${option.keywords ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      })
    : options;

  function place() {
    const rect = button.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - 8;
    const aboveRoom = rect.top - 8;
    const above = below < 220 && aboveRoom > below;
    setSpot({
      left: rect.left,
      top: above ? rect.top - 4 : rect.bottom + 4,
      width: Math.max(rect.width, 260),
      maxHeight: Math.min(320, Math.max(160, above ? aboveRoom : below)),
      above,
    });
  }

  useLayoutEffect(() => {
    if (open) place();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDown(event: MouseEvent) {
      const target = event.target as Node;
      if (panel.current?.contains(target) || button.current?.contains(target))
        return;
      setOpen(false);
    }
    function onMove(event: Event) {
      if (panel.current?.contains(event.target as Node)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [open]);

  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function openList() {
    setQuery("");
    setActive(
      Math.max(
        0,
        options.findIndex((option) => option._id === value),
      ),
    );
    setOpen(true);
  }

  function choose(id: string) {
    onChange(id);
    setOpen(false);
    button.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((current) => Math.min(matches.length - 1, current + 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const option = matches[active];
      if (option) {
        choose(option._id);
        // Picked from the keyboard: carry on to the next field.
        requestAnimationFrame(() => {
          if (button.current) focusNext(button.current);
        });
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }
  }

  // Typing on the closed button opens the list with that first letter already searched.
  function onButtonKeyDown(event: KeyboardEvent) {
    if (open || disabled) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openList();
    } else if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      event.key !== " "
    ) {
      event.preventDefault();
      openList();
      setQuery(event.key);
      setActive(0);
    }
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-field
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onButtonKeyDown}
        className={`flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white text-left text-sm disabled:cursor-not-allowed disabled:bg-slate-50 ${
          selected && selected._id !== "" ? "text-slate-700" : "text-slate-400"
        } ${className}`}
      >
        <span className="truncate">{selected?.name ?? placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-slate-400" />
      </button>
      {open && spot
        ? createPortal(
            <div
              ref={panel}
              style={{
                position: "fixed",
                left: spot.left,
                top: spot.top,
                width: spot.width,
                maxHeight: spot.maxHeight,
                transform: spot.above ? "translateY(-100%)" : undefined,
              }}
              className="z-[90] flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
            >
              <div className="relative border-b border-slate-100 p-2">
                <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  autoFocus
                  aria-label={searchPlaceholder.replace(/\.+$/, "")}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKeyDown}
                  placeholder={searchPlaceholder}
                  className="h-9 w-full rounded-lg border border-slate-200 pr-2 pl-8 text-sm outline-none placeholder:text-slate-400 focus:border-[#1e4bb8]"
                />
              </div>
              <ul
                ref={list}
                role="listbox"
                className="min-h-0 flex-1 overflow-y-auto py-1"
              >
                {matches.length === 0 ? (
                  <li className="px-3 py-2 text-sm text-slate-400">
                    {emptyText}
                  </li>
                ) : (
                  matches.map((option, index) => (
                    <li
                      key={option._id}
                      role="option"
                      data-index={index}
                      aria-selected={option._id === value}
                      onMouseEnter={() => setActive(index)}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => choose(option._id)}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm ${
                        index === active
                          ? "bg-blue-50 text-[#1e4bb8]"
                          : "text-slate-700"
                      } ${option._id === value ? "font-medium" : ""}`}
                    >
                      <span className="truncate">{option.name}</span>
                      {option.hint ? (
                        <span className="shrink-0 text-xs text-slate-400">
                          {option.hint}
                        </span>
                      ) : null}
                    </li>
                  ))
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

// Product rows carry a SKU; parties carry a code and phone. These turn them into options.
export function productOptionsOf(
  products: { _id: string; name: string; sku?: string }[],
): SearchOption[] {
  return products.map((product) => ({
    _id: product._id,
    name: product.name,
    hint: product.sku,
  }));
}

export function partyOptionsOf(
  parties: { _id: string; name: string; code?: string; phone?: string }[],
): SearchOption[] {
  return parties.map((party) => ({
    _id: party._id,
    name: party.name,
    hint: party.phone || undefined,
    keywords: party.code,
  }));
}
