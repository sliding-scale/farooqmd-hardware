import { ConvexReactClient } from "convex/react";

const url = import.meta.env.VITE_CONVEX_URL;

export const convexClient =
  typeof url === "string" && url.length > 0 ? new ConvexReactClient(url) : null;
