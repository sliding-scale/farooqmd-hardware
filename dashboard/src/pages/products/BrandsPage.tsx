import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../backend/convex/_generated/api";
import type { Id } from "../../../../backend/convex/_generated/dataModel";
import { CatalogPage } from "./CatalogPage";

export function BrandsPage() {
  const items = useQuery(api.brands.list);
  const create = useMutation(api.brands.create);
  const update = useMutation(api.brands.update);
  const remove = useMutation(api.brands.remove);

  return (
    <CatalogPage
      title="Brands"
      intro="Brands you buy and sell."
      noun="brand"
      items={items}
      onSave={async ({ id, name, description }) => {
        if (id) {
          await update({ id: id as Id<"brands">, name, description });
          return;
        }
        await create({ name, description });
      }}
      onDelete={async (id) => {
        await remove({ id: id as Id<"brands"> });
      }}
    />
  );
}
