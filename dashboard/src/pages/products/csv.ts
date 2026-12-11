export type CsvProduct = {
  name: string;
  sku: string;
  location: string;
  category: string;
  brand: string;
  costPrice: number;
  salePrice: number;
  qty: number;
  reorderLevel: number;
};

const fields = {
  name: "name",
  product: "name",
  productname: "name",
  sku: "sku",
  location: "location",
  category: "category",
  brand: "brand",
  costprice: "costPrice",
  cost: "costPrice",
  saleprice: "salePrice",
  sale: "salePrice",
  price: "salePrice",
  qty: "qty",
  quantity: "qty",
  stock: "qty",
  qtyonhand: "qty",
  reorderlevel: "reorderLevel",
  reorder: "reorderLevel",
} as const;

export const csvTemplate = [
  "name,sku,location,category,brand,costPrice,salePrice,qty,reorderLevel",
  "Emulsion 20L,HW-1001,Aisle 2,Paint,Dulux,4500,5200,8,3",
].join("\n");

function parseCells(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  return rows;
}

function headerKey(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z]/g, "");
}

function amount(value: string) {
  const cleaned = value.replace(/rs\.?/gi, "").replace(/,/g, "").trim();
  if (!cleaned) return 0;
  return Number(cleaned);
}

export function parseProductCsv(text: string) {
  const table = parseCells(text);
  if (table.length === 0) {
    return { rows: [] as CsvProduct[], errors: ["The file is empty."] };
  }
  const header = table[0].map((cell) => fields[headerKey(cell) as keyof typeof fields]);
  if (!header.includes("name") || !header.includes("sku")) {
    return {
      rows: [] as CsvProduct[],
      errors: ["The first row needs name and sku columns."],
    };
  }
  const rows: CsvProduct[] = [];
  const errors: string[] = [];
  table.slice(1).forEach((cells, index) => {
    const rowNumber = index + 2;
    const record: CsvProduct = {
      name: "",
      sku: "",
      location: "",
      category: "",
      brand: "",
      costPrice: 0,
      salePrice: 0,
      qty: 0,
      reorderLevel: 0,
    };
    header.forEach((field, cellIndex) => {
      if (!field) return;
      const value = cells[cellIndex] ?? "";
      if (field === "costPrice" || field === "salePrice" || field === "qty" || field === "reorderLevel") {
        const number = amount(value);
        if (!Number.isFinite(number)) {
          errors.push(`Row ${rowNumber}: ${field} is not a number.`);
          return;
        }
        record[field] = number;
        return;
      }
      record[field] = value.trim();
    });
    if (!record.name.trim() && !record.sku.trim()) return;
    rows.push(record);
  });
  return { rows, errors };
}
