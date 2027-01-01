import { UpdateProvider } from "./features/updates/Updates.js";
import { FontProvider } from "./features/preferences/FontProvider.js";
import { lazy, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ModalBackground } from "./components/ui/ModalBackground.js";
import { PreferencesContext } from "./features/preferences/runtime.js";
import { usePreferences } from "./features/preferences/use-preferences.js";
import { StartupSplash } from "./features/startup/StartupSplash.js";
import "./styles/global.css";

const App = lazy(() => import("./app/App.js"));

function Desktop() {
  const shared = usePreferences();
  return (
    <PreferencesContext value={shared.preferences}>
      <StartupSplash>
        <UpdateProvider>
          <App shared={shared} />
        </UpdateProvider>
      </StartupSplash>
    </PreferencesContext>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Corax desktop UI root is missing");

createRoot(root).render(
  <StrictMode>
    <FontProvider>
      <ModalBackground element={root}>
        <Desktop />
      </ModalBackground>
    </FontProvider>
  </StrictMode>,
);
