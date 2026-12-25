/** Line icons on a 20 × 20 grid, drawn with the page's stroke style (styles.css: svg). */
const PATHS = {
  // The Goals mode's telescope: Tabler Icons 3.19.0, icons/outline/telescope.svg, MIT, (c) 2020-2024 Paweł Kuna
  // (https://github.com/tabler/tabler-icons). Its four paths unchanged, one after another; drawn on its own 24 × 24
  // grid (BOX below). See THIRD-PARTY-NOTICES.md.
  scope: "M6 21l6 -5l6 5M12 13v8M3.294 13.678l.166 .281c.52 .88 1.624 1.265 2.605 .91l14.242 -5.165a1.023 1.023 0 0 0 .565 -1.456l-2.62 -4.705a1.087 1.087 0 0 0 -1.447 -.42l-.056 .032l-12.694 7.618c-1.02 .613 -1.357 1.897 -.76 2.905zM14 5l3 5.5",
  // A goal's workbench: a small window with its two things in it, each with its name at the top (desk.md §17.2).
  desk: "M4 4h12a1.5 1.5 0 0 1 1.5 1.5v9A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9A1.5 1.5 0 0 1 4 4zM10 4v12M5 7.2h2.4M12.6 7.2H15",
  // A bench's components (docs/design/workbench.md §5): a door to go out through, the way out of the page, and
  // waiting on someone (an hourglass).
  door: "M5.5 16.5v-13h9v13M3.5 16.5h13M11.7 10.2h.4",
  out: "M9 5H5v10h10v-4M11.5 4.5h4v4M15.5 4.5 9.5 10.5",
  wait: "M5.5 3.5h9M5.5 16.5h9M6.5 3.5c0 3.6 3.5 4.3 3.5 6.5s-3.5 2.9-3.5 6.5M13.5 3.5c0 3.6-3.5 4.3-3.5 6.5s3.5 2.9 3.5 6.5",
  route: "M4.5 16.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM15.5 6.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM6 15h5.5a2.5 2.5 0 0 0 0-5h-3a2.5 2.5 0 0 1 0-5H14",
  bell: "M4 14.5h12l-1.5-2V8.5a4.5 4.5 0 0 0-9 0v4zM8.2 16.8a1.9 1.9 0 0 0 3.6 0",
  ring: "M10 15.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z",
  ringDone: "M10 15.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM7.6 10.2l1.7 1.7 3.2-3.5",
  todo: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM7 10.2l2 2 4-4.4",
  inbox: "M3.5 11.5 5.5 5h9l2 6.5V15.5h-13zM3.5 11.5H8l1 2h2l1-2h4.5",
  // Zirma's mark where it stands still and small (a page's talks, a material's button, the margin, a tidy): the
  // figure as it turns while working (entity/tesseract.js, turn2), about 36° in, when its outline is a diamond
  // leaning up to the right. The outer diamond, the inner cube pressed into a small one, and the four edges joining
  // their corners (the user chose this drawing over the four-pointed star, 2026-12-18). Straight lines only.
  // The live figure is drawn on its own.
  zirma: "M3.9 9.5 12 2.1 16.1 7.9 10.4 18ZM7.6 9.4 11.2 6.1 13.1 8.7 10.5 13.2ZM3.9 9.5 7.6 9.4M12 2.1 11.2 6.1M16.1 7.9 13.1 8.7M10.4 18 10.5 13.2",
  chat: "M4 5.5h12v8H9l-3.5 3v-3H4z",
  // Whether Zirma may read a web page on a goal's desk (workbench.md §16.17 5): an eye open, and one shut (its lid and
  // lashes).
  eye: "M2.5 10c2-3.6 4.6-5.4 7.5-5.4s5.5 1.8 7.5 5.4c-2 3.6-4.6 5.4-7.5 5.4S4.5 13.6 2.5 10zM10 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6",
  eyeShut: "M3 8.5c2 2.8 4.4 4.2 7 4.2s5-1.4 7-4.2M10 12.7v2.6M5.4 11.4l-1.4 2M14.6 11.4l1.4 2",
  // Back into its tab (a conversation on a goal's desk): a sheet going up into the bar.
  tuck: "M4 4.5h12M10 16V8M6.5 11.5 10 8l3.5 3.5",
  // Selected words in a note (notes-zirma.md 2.6): what they mean, and the same words in the other language.
  explain: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM8 8a2 2 0 1 1 3 1.7c-.7.4-1 .9-1 1.6M10 13.8v.2",
  translate: "M3 5h7M6.5 3.5V5M4.5 5c.6 2.4 2.2 4.2 4.5 5.2M8.5 5c-.6 2.4-2.2 4.2-4.5 5.2M10.5 17l3-7.5 3 7.5M11.6 14.6h3.8",
  copy: "M4.5 3h7a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 11.5v-7A1.5 1.5 0 0 1 4.5 3zM13 7h2.5a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15.5V13",
  again: "M16 10a6 6 0 1 1-1.8-4.3M16.2 3.6v3.6h-3.6",
  putin: "M11.5 3.5h-6v13h9v-10zM11.5 3.5v3h3M10 8.5v5M8 11.5l2 2 2-2",
  sendMail: "m3 9 13.5-5.5-4.8 13-2.9-5.4L3 9zm5.8 2.1 7.7-7.6",
  trash: "M4.5 6h11M8 6V4.2h4V6M6 6l.7 10h6.6L14 6M8.7 8.5v5M11.3 8.5v5",
  write: "M9 4.5H4.5v11h11V11M8.4 11.8l.6-2.7 6.2-6.2 2.1 2.1-6.2 6.2-2.7.6z",
  more: "M4 10h.45M9.8 10h.45M15.6 10h.45",
  plus: "M10 4.5v11M4.5 10h11",
  clock: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 6.5V10l2.5 1.5",
  history: "M3.5 10a6.5 6.5 0 1 0 2-4.7M3.5 4v3.5H7M10 7v3.2l2.2 1.3",
  cal: "M4 5.5h12v10.5H4zM4 9h12M7.5 3.5v3.5M12.5 3.5v3.5",
  mail: "M3.5 5.5h13v9.5h-13zM4 6l6 4.75L16 6",
  // A new letter: the envelope, open at its corner for a plus (not Notes' pen, `write`).
  mailNew: "M10.5 15h-7V5.5h13v5M4 6l6 4.75L16 6M15 12.5v5M12.5 15h5",
  flag: "M5.5 17V3.5M5.5 4h9l-2.2 3.5 2.2 3.5h-9",
  star: "m10 2.8 2.2 4.5 5 .7-3.6 3.5.9 5L10 14.1l-4.5 2.4.9-5L2.8 8l5-.7z",
  search: "M9 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM13.5 13.5 17 17",
  list: "M7.5 5.5h8.5M7.5 10h8.5M7.5 14.5h8.5M4 5.5h.45M4 10h.45M4 14.5h.45",
  // The four squares are not drawn any more (the user, 2026-12-16): a view of cards is two cards side by side.
  cards: "M5 4.5h3.5a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM11.5 4.5H15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-3.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1z",
  gauge: "M3.5 14.5a6.5 6.5 0 1 1 13 0M10 14.5l3.2-4.2",
  import: "M10 3.5v9M6.5 9 10 12.5 13.5 9M4 15.5h12",
  rail: "M3.5 4.5h13v11h-13zM8 4.5v11",
  wide: "M7 4H4v3M13 4h3v3M7 16H4v-3M13 16h3v-3",
  narrow: "M4 7h3V4M16 7h-3V4M4 13h3v3M16 13h-3v3",
  panel: "M3.5 4.5h13v11h-13zM12 4.5v11",
  // A sheet on a desk (docs/design/workbench.md §16.5): to the other side, and up out of the middle to the row.
  swap: "M4.5 7.5h11M12.5 4.5l3 3-3 3M15.5 12.5h-11M7.5 9.5l-3 3 3 3",
  aside: "M3.5 4.5H10v11H3.5zM12.6 10h4.4M14.8 7.8v4.4",
  down: "M5 8l5 5 5-5",
  up: "M5 12l5-5 5 5",
  archive: "M4 6h12M5 6v9h10V6M8 9h4",
  close: "M6 6l8 8M14 6l-8 8",
  menu: "M4 6h12M4 10h12M4 14h12",
  shield: "M10 3.5 15.5 5.5v4.5c0 3.5-5.5 6.5-5.5 6.5S4.5 13.5 4.5 10V5.5z",
  code: "M7 6.5 3.5 10 7 13.5M13 6.5l3.5 3.5-3.5 3.5M11.2 4.5l-2.4 11",
  home: "M3.5 9.2 10 3.8l6.5 5.4V16h-4.4v-4.2H7.9V16H3.5z",
  folder: "M3 6a1.5 1.5 0 0 1 1.5-1.5h3.2l1.6 1.6h6.2A1.5 1.5 0 0 1 17 7.6v6.9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 14.5z",
  back: "M12 5l-5 5 5 5",
  forward: "M8 5l5 5-5 5",
  check: "M5 10.5l3.2 3.2L15 7",
  terminal: "M3.5 4.5h13v11h-13zM6.5 8l2.5 2-2.5 2M10.5 12.5h3",
  globe: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM3 10h14M10 3c2.2 2 3.2 4.3 3.2 7s-1 5-3.2 7c-2.2-2-3.2-4.3-3.2-7s1-5 3.2-7",
  clip: "M14.5 9.5 9.6 14.4a3 3 0 0 1-4.2-4.2l5.6-5.6a2 2 0 0 1 2.8 2.8L8.3 12.9a1 1 0 0 1-1.4-1.4l4.6-4.6",
  page: "M5.5 3.5h5.5l3.5 3.5v9.5h-9zM11 3.5V7h3.5",
  /** Pages brought into a question (notes-agent.md §3.5): a page with a plus. */
  pages: "M4.5 3.5h6L14 7v3.5M10.5 3.5V7H14M4.5 3.5v13H10M15 12.5v5M12.5 15h5",
  link: "M8.5 11.5a3 3 0 0 0 4.2 0l2-2a3 3 0 0 0-4.2-4.2l-.7.7M11.5 8.5a3 3 0 0 0-4.2 0l-2 2a3 3 0 0 0 4.2 4.2l.7-.7",
  // A desk's small pieces (docs/design/workbench.md §16.5): a link kept at the top (a pin).
  pin: "M7.5 3.5h5l-.6 4.6 2.6 3.2h-9l2.6-3.2zM10 11.3v5.2",
  model: "M6 6h8v8H6zM8.5 8.5h3v3h-3zM8 3.5V6M12 3.5V6M8 14v2.5M12 14v2.5M3.5 8H6M3.5 12H6M14 8h2.5M14 12h2.5",
  sliders: "M3 6.5h3m4 0h7M3 13.5h7m4 0h3M10 6.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM14 13.5a2 2 0 1 1-4 0 2 2 0 0 1 4 0z",
  bulb: "M8 15h4M8.5 17.5h3M10 3a5 5 0 0 0-3 9c.6.5 1 1.1 1 1.8V14h4v-.2c0-.7.4-1.3 1-1.8A5 5 0 0 0 10 3",
  sun: "M10 13.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM10 3v1.6M10 15.4V17M3 10h1.6M15.4 10H17M5.05 5.05l1.15 1.15M13.8 13.8l1.15 1.15M5.05 14.95l1.15-1.15M13.8 6.2l1.15-1.15",
  moon: "M16.3 10.55A6.3 6.3 0 1 1 9.45 3.7a4.9 4.9 0 0 0 6.85 6.85z",
  speaker: "M3.5 8h3l4-3.5v11l-4-3.5h-3zM13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.3 6.3 0 0 1 0 9",
  muted: "M3.5 8h3l4-3.5v11l-4-3.5h-3zM13 8l4 4M17 8l-4 4",
  stop: "M6 6h8v8H6z",
  mic: "M10 12.5a2.5 2.5 0 0 0 2.5-2.5V5.5a2.5 2.5 0 0 0-5 0V10a2.5 2.5 0 0 0 2.5 2.5zM5.5 9.5a4.5 4.5 0 0 0 9 0M10 14v2.5M7.5 16.5h5",
  person: "M10 10a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM4 16.5c.6-2.8 3-4.3 6-4.3s5.4 1.5 6 4.3",
  layers: "M10 3.5 3.5 7 10 10.5 16.5 7zM3.5 10.2 10 13.7l6.5-3.5M3.5 13.2 10 16.7l6.5-3.5",
  plug: "M7.5 3.5V7M12.5 3.5V7M5.5 7h9v2.5a4.5 4.5 0 0 1-9 0zM10 14v2.5",
  phone: "M6.5 3.5h7a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1zM9 14.2h2",
  branch: "M6.5 5.5a1.5 1.5 0 1 0 0-.01zM6.5 16a1.5 1.5 0 1 0 0-.01zM13.5 7.5a1.5 1.5 0 1 0 0-.01zM6.5 6.5v8M13.5 9c0 3-7 2.5-7 5.5",
  play: "M7 5.2v9.6L14.5 10z",
  image: "M3.5 4.5h13v11h-13zM3.5 13.2l3.6-3.6 3.2 3.2 2.3-2.3 3.9 3.9M13 7.8h.01",
  camera: "M3 6.8h2.9l1.3-2h5.6l1.3 2H17v8.7H3zM10 13.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z",
  video: "M3 5.5h10v9H3zM13 8.6l4-2.1v7l-4-2.1",
  // A to-do: a rounded box with its tick leaving it, open like the clip beside it on a phone (no hard square).
  checkbox: "M15 10v2.8a2.2 2.2 0 0 1-2.2 2.2H7.2A2.2 2.2 0 0 1 5 12.8V7.2A2.2 2.2 0 0 1 7.2 5h4.8M8 9.4l2 2 5.6-6",
  // The keyboard put away: two rows of keys (dots, and a space bar) with no frame, and well below them an arrow down.
  // A frame round the keys read as a face or a speech bubble at this size.
  keyboardDown: "M4.8 4h.01M8.27 4h.01M11.73 4h.01M15.2 4h.01M4.8 7.2h.01M15.2 7.2h.01M8.2 7.2h3.6M7.6 14.2l2.4 2.2 2.4-2.2",
  gear: "M8.21 4.8L8.59 2.74A7.4 7.4 0 0 1 11.41 2.74L11.79 4.8A5.5 5.5 0 0 1 13.61 5.85L15.58 5.15A7.4 7.4 0 0 1 17 7.59L15.4 8.95A5.5 5.5 0 0 1 15.4 11.05L17 12.41A7.4 7.4 0 0 1 15.58 14.85L13.61 14.15A5.5 5.5 0 0 1 11.79 15.2L11.41 17.26A7.4 7.4 0 0 1 8.59 17.26L8.21 15.2A5.5 5.5 0 0 1 6.39 14.15L4.42 14.85A7.4 7.4 0 0 1 3 12.41L4.6 11.05A5.5 5.5 0 0 1 4.6 8.95L3 7.59A7.4 7.4 0 0 1 4.42 5.15L6.39 5.85A5.5 5.5 0 0 1 8.21 4.8zM10 12.4a2.4 2.4 0 1 0 0-4.8 2.4 2.4 0 0 0 0 4.8z",
} as const;

export type IconName = keyof typeof PATHS;

/** Icons drawn on a grid of their own (a borrowed one, kept as it was drawn). The stroke is widened to match
 * (styles.css: svg[data-box]), so it looks as thick as the others at the same size. */
const BOX: Partial<Record<IconName, number>> = { scope: 24 };

/** The same icon as markup, for pieces built outside React (a ProseMirror decoration, a button a card draws). */
export function iconMarkup(name: IconName): string {
  const box = BOX[name] ?? 20;
  return `<svg viewBox="0 0 ${box} ${box}" data-icon="${name}"${box === 20 ? "" : ` data-box="${box}"`} aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
}

/** The mark's outer diamond: the first shape of its path. */
const MARK_EDGE = PATHS.zirma.slice(0, PATHS.zirma.indexOf("Z") + 1);

/** Zirma's mark beside something it does or did. While `busy` its lines are faint and a light goes round its edge;
 * done, they come back to full (styles.css .mark-lines, .mark-light). */
export function ZirmaMark({ busy, label }: { busy?: boolean; label?: string }) {
  return (
    <svg viewBox="0 0 20 20" data-icon="zirma" data-busy={busy || undefined} aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined}>
      <path className="mark-lines" d={PATHS.zirma} />
      {busy && <path className="mark-light" d={MARK_EDGE} pathLength={100} />}
    </svg>
  );
}

export function Icon({ name, label }: { name: IconName; label?: string }) {
  const box = BOX[name] ?? 20;
  return (
    <svg viewBox={`0 0 ${box} ${box}`} data-icon={name} data-box={box === 20 ? undefined : box} aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined}>
      <path d={PATHS[name]} />
    </svg>
  );
}
