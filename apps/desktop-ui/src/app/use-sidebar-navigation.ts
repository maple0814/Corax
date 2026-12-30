import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

function compactNavigation(): boolean {
  return typeof window !== "undefined" && window.innerWidth <= 899;
}

export function useSidebarNavigation(settingsOpen: boolean) {
  const [isCompact, setIsCompact] = useState(compactNavigation);
  const [sidebarOpen, setSidebarOpen] = useState(() => !compactNavigation());
  const previousOpen = useRef(sidebarOpen);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);
  const toggleSidebar = useCallback(() => setSidebarOpen((open) => !open), []);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 899px)");
    let previousWidth = -1;
    const resize = () => {
      if (window.innerWidth === previousWidth) return;
      previousWidth = window.innerWidth;
      const compact = compactNavigation();
      setIsCompact(compact);
      if (compact) closeSidebar();
    };
    resize();
    query.addEventListener("change", resize);
    window.addEventListener("resize", resize);
    const observer = new ResizeObserver(resize);
    observer.observe(document.documentElement);
    return () => {
      query.removeEventListener("change", resize);
      window.removeEventListener("resize", resize);
      observer.disconnect();
    };
  }, [closeSidebar]);

  useLayoutEffect(() => {
    if (settingsOpen) return;
    const closed = previousOpen.current && !sidebarOpen;
    previousOpen.current = sidebarOpen;
    if (isCompact && sidebarOpen) {
      document.querySelector<HTMLElement>("#thread-navigation button")?.focus();
    } else if (closed) {
      // The dismissed navigation may still own focus until WebKit resolves
      // inert. Leave a new destination (e.g. conversation search) alone.
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        active.closest("#thread-navigation, .sidebar-backdrop")
      )
        document.querySelector<HTMLElement>(".mobile-nav-button")?.focus();
    }
  }, [isCompact, sidebarOpen, settingsOpen]);

  return { isCompact, sidebarOpen, closeSidebar, toggleSidebar };
}
