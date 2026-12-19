import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { SearchSelect, type SearchOption } from "./SearchSelect";

type OptionProps = { value?: string | number; children?: ReactNode };

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean")
    return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node))
    return textOf(node.props.children);
  return "";
}

function collect(children: ReactNode, into: SearchOption[]) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      collect((child.props as { children?: ReactNode }).children, into);
      return;
    }
    if (child.type === "option") {
      const props = child.props as OptionProps;
      const name = textOf(props.children);
      into.push({ _id: String(props.value ?? name), name });
    }
  });
}

// A drop-in for <select>: takes the same <option> children and onChange(event) shape,
// but opens a list with a search box instead of the native dropdown.
export function Select({
  value,
  onChange,
  children,
  className = "",
  disabled,
  title,
  "aria-label": ariaLabel,
}: {
  value: string | number;
  onChange?: (event: { target: { value: string } }) => void;
  children?: ReactNode;
  className?: string;
  disabled?: boolean;
  title?: string;
  "aria-label"?: string;
}) {
  const options: SearchOption[] = [];
  collect(children, options);
  const label = ariaLabel?.toLowerCase().replace(/^filter by /, "");
  return (
    <span title={title} className="contents">
      <SearchSelect
        value={String(value)}
        options={options}
        onChange={(id) => onChange?.({ target: { value: id } })}
        placeholder={options[0]?.name ?? "Select..."}
        searchPlaceholder={label ? `Search ${label}...` : "Search..."}
        emptyText="No matches."
        ariaLabel={ariaLabel}
        disabled={disabled}
        className={`min-w-0 ${className}`}
      />
    </span>
  );
}
