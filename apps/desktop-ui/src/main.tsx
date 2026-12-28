import { FontProvider } from "./features/preferences/FontProvider.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.js";
import { ModalBackground } from "./components/ui/ModalBackground.js";
import "./styles/global.css";

const root = document.getElementById("root");
if (!root) throw new Error("Corax desktop UI root is missing");

createRoot(root).render(
  <StrictMode>
    <FontProvider>
      <ModalBackground element={root}>
        <App />
      </ModalBackground>
    </FontProvider>
  </StrictMode>,
);
