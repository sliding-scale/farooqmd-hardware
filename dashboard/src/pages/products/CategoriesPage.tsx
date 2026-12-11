import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { CatalogPage } from "./CatalogPage";

export function CategoriesPage() {
  const items = useQuery(api.categories.list);
  const create = useMutation(api.categories.create);
  const update = useMutation(api.categories.update);
  const remove = useMutation(api.categories.remove);

  return (
    <CatalogPage
      title="Categories"
      intro="Groups for products, such as paint, tools, or electrical."
      noun="category"
      items={items}
      onSave={async ({ id, name, description }) => {
        if (id) {
          await update({ id: id as Id<"categories">, name, description });
          return;
        }
        await create({ name, description });
      }}
      onDelete={async (id) => {
        await remove({ id: id as Id<"categories"> });
      }}
    />
  );
}
