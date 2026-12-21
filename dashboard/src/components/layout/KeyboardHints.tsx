import { useAuth } from "../../lib/auth";
import { shortcutsForRole } from "../../nav";

function Key({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-sans text-[11px] font-medium text-slate-600">
      {children}
    </kbd>
  );
}

// The keys, always on screen so nobody has to remember them.
export function KeyboardHints() {
  const { user } = useAuth();
  const keys = shortcutsForRole(user.role);
  return (
    <div className="hidden shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-1.5 text-xs text-slate-500 md:flex print:hidden">
      <span className="flex items-center gap-1">
        <Key>↑↓←→</Key> Move
      </span>
      <span className="flex items-center gap-1">
        <Key>Enter</Key> Open / next
      </span>
      <span className="flex items-center gap-1">
        <Key>Esc</Key> Menu
      </span>
      {keys.length > 0 ? <span className="h-3 w-px bg-slate-200" /> : null}
      {keys.map((item) => (
        <span key={item.key} className="flex items-center gap-1">
          <Key>{item.key}</Key> {item.label}
        </span>
      ))}
    </div>
  );
}
