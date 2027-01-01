import React from "react";

const paths = {
  plug: "m14 4 2-2m2 6 3-3m-9 1 6 6-3 3a4 4 0 0 1-6-6l3-3ZM9 15l-6 6m8-16 8 8",
  expand: "M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5",
  shrink: "M4 9h5V4m11 5h-5V4M9 20v-5H4m11 5v-5h5",
  workflow:
    "M4 3h6v6H4zM14 15h6v6h-6zM7 9v6a3 3 0 0 0 3 3h4M14 6h6m-3-3 3 3-3 3",
  diagram: "M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4",
  changes:
    "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9Zm0 0v6h6M8 11h4m-2-2v4m-2 4h7",
  keyboard:
    "M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M8 15h8",
  computer:
    "M4 16V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10m-16 0h16l2 3q0 1-1 1H3q-1 0-1-1Z",
  rightPanel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm10 0v16",
  bottomPanel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 14h18",
  sliders:
    "M3 6h3m6 0h9M3 18h10m6 0h2M12 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm7 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  palette:
    "M12 3a9 9 0 1 0 0 18c2.5 0 1-3 1-4.5s1-2 2.5-2H18c5.5 0 3.7-11.5-6-11.5ZM7 12h.1M9 8h.1m4-1h.1m3.9 3h.1",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5",
  robot:
    "M5 7h14q1 0 1 1v10q0 1-1 1H5q-1 0-1-1V8q0-1 1-1Zm7 0V3H9M1 12h3m16 0h3M9 12v3m6-3v3",
  more: "M4 12h1m6 0h1m6 0h1",
  check: "m5 12 4 4L19 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2",
  lock: "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM7 10V7a5 5 0 1 1 10 0v3",
  addCircle: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v10M7 12h10",
  paperclip:
    "m20 11-8.7 8.7a5.7 5.7 0 0 1-8-8L12 3a4 4 0 1 1 5.7 5.7L9 17.4a2.1 2.1 0 0 1-3-3l8-8",
  layers: "m12 3 10 5-10 5L2 8Zm-10 9 10 5 10-5M2 16l10 5 10-5",
  database:
    "M4 5.5C4 3.6 7.6 2 12 2s8 1.6 8 3.5S16.4 9 12 9 4 7.4 4 5.5Zm0 0v6c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5v-6M4 11.5v6c0 1.9 3.6 3.5 8 3.5s8-1.6 8-3.5v-6",
  gauge: "M4.9 19.1a10 10 0 1 1 14.2 0M12 13l5-5m-5 11v.1",
  copy: "M8 8h12v13H8Zm-4 8H3V3h12v2",
  code: "m8 6-5 6 5 6m8-12 5 6-5 6m-2-14-4 16",
  back: "M20 12H4m7-7-7 7 7 7",
  panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16",
  compose:
    "M13 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-7M17.6 3.4a2.1 2.1 0 0 1 3 3l-9.5 9.5-4.1 1.1 1.1-4.1Z",
  search:
    "M17.7 10.4a7.3 7.3 0 1 1-14.6 0 7.3 7.3 0 1 1 14.6 0ZM15.6 15.6l5.4 5.4",
  folder:
    "M2.5 7a2 2 0 0 1 2-2h5l2.5 2.5h7.5a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2ZM3 10.5h18",
  settings:
    "M10.4 2h3.2l.9 2.5 2.1.9 2.5-1.1 2.1 2.4-1.1 2.4.8 2.1L23 12l-.4 3-2.6.7-1 2 .7 2.2-2.7 1.7-2-1.5-2.3.4L11.5 22l-3-.8-.1-2.3-2-1.5-2.5.1L2.5 15l1.6-2-.1-2.4-1.5-1.9L4 6.2l2.4.3 2-1.3ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Z",
  language:
    "M2 5h12M8 2v3m4 0q-1.5 8-10 12m2-9q2 4 6 6m1 7 5-12h1l5 12m-9.2-4.5h7.4",
  chevron: "m7 10 5 5 5-5",
  right: "m9 6 6 6-6 6",
  left: "m15 6-6 6 6 6",
  plus: "M5 12h14M12 5v14",
  pin: "m15 3 6 6-3 1-4 5v3l-8-8h3l5-4 1-3Zm-5 11-7 7",
  archive: "M3 4h18v4H3zM5 8v12h14V8m-10 4h6",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  editBranch:
    "M6 3v12m0-5c7 0 9 0 9-5M4 18a2 2 0 1 0 4 0 2 2 0 1 0-4 0M12 21l1-4 6-6 3 3-6 6z",
  star: "m12 2.5 2.9 6 6.6.9-4.8 4.7 1.1 6.6-5.8-3.1-5.8 3.1 1.1-6.6-4.8-4.7 6.6-.9Z",
  close: "m6 6 12 12M6 18 18 6",
  up: "M12 20V4m-7 7 7-7 7 7",
  down: "M12 4v16m-7-7 7 7 7-7",
  shield:
    "M12 2.5c3 2 6.2 3 8 3.5v6c0 5-4.6 8.2-8 9.6C8.6 20.2 4 17 4 12V6c1.8-.5 5-1.5 8-3.5ZM9 12l2 2 4-4",
  terminal:
    "M5 4.5h14A2.5 2.5 0 0 1 21.5 7v10a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 17V7A2.5 2.5 0 0 1 5 4.5Zm2 4 3.5 3.5L7 15.5m6 .1h4",
  activity: "M2 12h5l3-8 4.5 16 3-8H22",
  gear: "M12 3.5v2m0 13v2M3.5 12h2m13 0h2M5.9 5.9l1.4 1.4m9.4 9.4 1.4 1.4m0-12.2-1.4 1.4m-9.4 9.4-1.4 1.4M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0Z",
  branch:
    "M6 3v12m3 3a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM18 9c0 7-9 2-10 7",
  spark: "m12 2 1.6 6.4L20 10l-6.4 1.6L12 18l-1.6-6.4L4 10l6.4-1.6L12 2Z",
  reconnect: "M20 4v6h-6m6 0a8.5 8.5 0 1 0 0 5",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.8 1.8M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.8-1.8",
  chat: "M21 11.5c0 4.8-4 8.5-9 8.5a10 10 0 0 1-4-.8L3 21l1.5-5A8 8 0 0 1 3 11.5C3 6.7 7 3 12 3s9 3.7 9 8.5Z",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
  brain:
    "M12 4.3a3.1 3.1 0 0 0-5.9 1.3A3.5 3.5 0 0 0 4.5 12a3.5 3.5 0 0 0 2 6.4 3.1 3.1 0 0 0 5.5 1.3m0-15.4a3.1 3.1 0 0 1 5.9 1.3 3.5 3.5 0 0 1 1.6 6.4 3.5 3.5 0 0 1-2 6.4 3.1 3.1 0 0 1-5.5 1.3M12 4.3v15.4m-5.3-11a2 2 0 0 0 2 2m-1.8 4.5a2 2 0 0 0 2-2m8.4-4.5a2 2 0 0 1-2 2m1.8 4.5a2 2 0 0 1-2-2",
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 17 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function BrandMark({
  size = 24,
  onError,
}: {
  size?: number;
  onError?: () => void;
}) {
  return (
    <img
      className="brand-mark"
      src="/brand/corax.webp"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      onError={onError}
    />
  );
}
