const paths = {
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
    "M6 3v12a6 6 0 0 0 6 6h6m0 0-3-3m3 3-3 3M6 9h8a4 4 0 0 0 4-4V3m0 0-3 3m3-3 3 3",
  spark: "m12 2 1.6 6.4L20 10l-6.4 1.6L12 18l-1.6-6.4L4 10l6.4-1.6L12 2Z",
  reconnect: "M20 4v6h-6m6 0a8.5 8.5 0 1 0 0 5",
  chat: "M21 11.5c0 4.8-4 8.5-9 8.5a10 10 0 0 1-4-.8L3 21l1.5-5A8 8 0 0 1 3 11.5C3 6.7 7 3 12 3s9 3.7 9 8.5Z",
};

export function Icon({
  name,
  size = 17,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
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

export function BrandMark() {
  return (
    <svg
      className="brand-mark"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect width="24" height="24" rx="6" fill="#111114" />
      <path fill="#fff" d="m12 4 6.6 3.8v3.4L12 7.4l-4 2.3v4.1l-2.7 1.6V7.8Z" />
      <path fill="#bfc2d1" d="m5.3 15.4 2.7-1.6 4 2.3v3.3Z" />
      <path fill="#f2f3fa" d="M12 9v2.3l6.7 3.9-2.8 1.6-6.7-3.9v-2.3Z" />
    </svg>
  );
}
