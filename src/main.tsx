import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@desrius/design-tokens/styles.css";
import "@desrius/app-shell/styles.css";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

