import { SearchSelect, productOptionsOf } from "./SearchSelect";

type Option = { _id: string; name: string; sku?: string };

// A product dropdown with a search box (name or SKU).
export function ProductPicker({
  value,
  options,
  onChange,
  placeholder = "Add product",
  className,
  disabled,
}: {
  value: string;
  options: Option[];
  onChange: (productId: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}) {
  return (
    <SearchSelect
      value={value}
      options={productOptionsOf(options)}
      onChange={onChange}
      placeholder={placeholder}
      searchPlaceholder="Search products by name or SKU..."
      emptyText="No products match."
      ariaLabel="Product"
      disabled={disabled}
      className={className}
    />
  );
}
