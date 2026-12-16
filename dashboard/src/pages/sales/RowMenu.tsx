import { MoreHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export function RowMenu({
  label,
  items,
}: {
  label: string;
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  const [pos, setPos] = useState<{ top: number; left: number; above: boolean } | null>(null);

  useEffect(() => {
    if (!pos) return;
    function close() {
      setPos(null);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setPos(null);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [pos]);

  return (
    <div className="flex justify-end">
      <button
        type="button"
        aria-label={label}
        aria-expanded={pos !== null}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          const above = window.innerHeight - rect.bottom < 180;
          setPos((current) =>
            current ? null : { top: above ? rect.top - 4 : rect.bottom + 4, left: rect.right, above },
          );
        }}
        className="inline-flex size-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
      >
        <MoreHorizontal className="size-4" />
      </button>
      {pos ? createPortal(
        <div
          className="fixed z-[60] min-w-40 whitespace-nowrap rounded-xl border border-slate-200 bg-white py-1 shadow-lg"
          style={{
            top: pos.top,
            left: pos.left,
            transform: pos.above ? "translate(-100%, -100%)" : "translateX(-100%)",
          }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setPos(null);
                item.onClick();
              }}
              className={`block w-full px-3 py-2 text-left text-sm hover:bg-slate-50 ${
                item.danger ? "text-rose-600" : "text-slate-700"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
