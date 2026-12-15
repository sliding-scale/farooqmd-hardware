import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export function SlideTable({ children, className = "" }: { children: ReactNode; className?: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);

  const update = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const max = Math.max(0, el.scrollWidth - el.clientWidth);
    const width = Math.max(1, el.clientWidth);
    const nextPages = Math.max(1, Math.ceil(el.scrollWidth / width));
    setCanLeft(el.scrollLeft > 8);
    setCanRight(max - el.scrollLeft > 8);
    setPages(nextPages);
    setPage(Math.min(nextPages - 1, Math.round(el.scrollLeft / width)));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    update();
    const frame = window.requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [update, children]);

  function slide(direction: -1 | 1) {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.round(el.clientWidth * 0.8), behavior: "smooth" });
  }

  const sliding = canLeft || canRight;

  return (
    <div className={`relative w-full min-w-0 max-w-full ${className}`}>
      {sliding ? (
        <button
          type="button"
          aria-label="Previous columns"
          disabled={!canLeft}
          onClick={() => slide(-1)}
          className="absolute top-1/2 left-1 z-10 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-sm disabled:opacity-30"
        >
          <ChevronLeft className="size-4" />
        </button>
      ) : null}
      {sliding ? (
        <button
          type="button"
          aria-label="Next columns"
          disabled={!canRight}
          onClick={() => slide(1)}
          className="absolute top-1/2 right-1 z-10 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-sm disabled:opacity-30"
        >
          <ChevronRight className="size-4" />
        </button>
      ) : null}
      <div
        ref={scroller}
        className="slide-table overflow-x-auto overscroll-x-contain"
      >
        {children}
      </div>
      {pages > 1 ? (
        <div className="flex items-center justify-center gap-1.5 py-2">
          {Array.from({ length: pages }, (_, index) => (
            <span
              key={index}
              className={`h-1.5 rounded-full transition-all ${
                index === page ? "w-4 bg-[#1e4bb8]" : "w-1.5 bg-slate-300"
              }`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
