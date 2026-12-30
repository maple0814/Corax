import { Button } from "@base-ui/react/button";
import { useContext, useLayoutEffect, useState } from "react";
import { BrandMark } from "../../components/Icon.js";
import { translate } from "../../i18n/index.js";
import { PreferencesContext } from "../preferences/runtime.js";
import { composingKey } from "../preferences/keyboard.js";
import "./startup.css";

const motionQuery = "(prefers-reduced-motion: reduce)";

export function StartupSplash() {
  const { general, appearance } = useContext(PreferencesContext);
  const [isVisible, setVisible] = useState(
    () => !appearance.reduceMotion && !window.matchMedia(motionQuery).matches,
  );
  useLayoutEffect(() => {
    if (!isVisible) return;
    const motion = window.matchMedia(motionQuery);
    const finish = () => setVisible(false);
    if (appearance.reduceMotion || motion.matches) return finish();
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat || composingKey(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finish();
      } else if (event.key === "Tab" || event.ctrlKey || event.metaKey)
        finish();
    };
    // Hidden WebViews may suspend CSS animations without firing animationend.
    const timeout = window.setTimeout(finish, 2100);
    window.addEventListener("keydown", onKey, true);
    motion.addEventListener("change", finish);
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("keydown", onKey, true);
      motion.removeEventListener("change", finish);
    };
  }, [isVisible, appearance.reduceMotion]);
  if (!isVisible) return null;
  return (
    <Button
      type="button"
      className="startup-splash"
      aria-label={translate(general.language, "skipStartupSplash")}
      onClick={() => setVisible(false)}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget) setVisible(false);
      }}
    >
      <BrandMark size={180} onError={() => setVisible(false)} />
    </Button>
  );
}
