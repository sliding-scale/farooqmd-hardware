import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ConvexProvider } from "convex/react";
import { BrowserRouter } from "react-router-dom";
import App from "./App.tsx";
import { convexClient } from "./lib/convex";
import "./index.css";

const app = (
  <BrowserRouter>
    <App />
  </BrowserRouter>
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {convexClient ? (
      <ConvexProvider client={convexClient}>{app}</ConvexProvider>
    ) : (
      app
    )}
  </StrictMode>,
);
