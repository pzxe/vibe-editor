// The interface's icons.
const ICONS = {
  search: "M8.75 3a5.75 5.75 0 0 1 4.57 9.24l3.22 3.22-1.08 1.08-3.22-3.22A5.75 5.75 0 1 1 8.75 3zm0 1.5a4.25 4.25 0 1 0 0 8.5 4.25 4.25 0 0 0 0-8.5z",
  plus: "M9.25 4h1.5v5.25H16v1.5h-5.25V16h-1.5v-5.25H4v-1.5h5.25z",
  send: "M10 3.5l5.5 5.5-1.06 1.06-3.69-3.69V16.5h-1.5V6.37L5.56 10.06 4.5 9z",
  stop: "M6 6h8v8H6z",
  close: "M5.6 4.5L10 8.9l4.4-4.4 1.1 1.1L11.1 10l4.4 4.4-1.1 1.1L10 11.1l-4.4 4.4-1.1-1.1L8.9 10 4.5 5.6z",
  check: "M8.2 13.2l-3.4-3.4 1.1-1.1 2.3 2.3 5.9-5.9 1.1 1.1z",
  alert: "M10 3l7.5 13h-15zM9.25 8v4h1.5V8zM9.25 13.25v1.5h1.5v-1.5z",
  undo: "M7.5 4.5v2.75H11a4.75 4.75 0 0 1 0 9.5H6v-1.5h5a3.25 3.25 0 0 0 0-6.5H7.5v2.75L3.25 8z",
  chevron: "M5.5 7.5L10 12l4.5-4.5 1 1L10 14 4.5 8.5z",
  compose: "M4 4h7v1.5H5.5v9h9V9H16v7H4zM14.6 3.4l2 2L11 11l-2.6.6L9 9z",
  file: "M5 3h6l4 4v10H5zM10.5 4.5V8H14z",
  film: "M3 4h14v12H3zM5 6v2h2V6zM5 12v2h2v-2zM13 6v2h2V6zM13 12v2h2v-2z",
  wave: "M4 8h1.5v4H4zM7 5h1.5v10H7zM10 7h1.5v6H10zM13 4h1.5v12H13zM16 8h1.5v4H16z",
};

export type IconName = keyof typeof ICONS;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={ICONS[name]} fillRule="evenodd" />
    </svg>
  );
}
