/** Custom drawn SVG icons. No emoji or unicode symbol glyphs anywhere in the UI. */
const wrap = (body: string, size = 24, cls = '') =>
  `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icon = {
  mine: (s?: number) => wrap(
    `<circle cx="12" cy="13" r="5.6" fill="currentColor" stroke="none"/>
     <path d="M12 4.2v2.6M12 19.2v2.2M3.6 13h2.4M18 13h2.6M6 7l1.8 1.8M16.3 17.2l1.6 1.6M6.1 19l1.7-1.7M16.2 8.8L18 7"/>
     <circle cx="10" cy="11" r="1.4" fill="#fff" stroke="none" opacity=".7"/>`, s),
  clock: (s?: number) => wrap(
    `<path d="M12 3.4c4.9-.2 8.7 3.7 8.6 8.7-.1 4.7-4 8.4-8.7 8.4-4.8 0-8.5-3.8-8.4-8.6.1-4.6 3.8-8.4 8.5-8.5z"/>
     <path d="M12 7.2v5.1l3.2 2"/>`, s),
  flag: (s?: number) => wrap(
    `<path d="M6.2 21V3.6"/>
     <path d="M6.6 4.2c3-1.3 5.2 1.4 8.3.6 1.4-.3 2.4-.9 3.3-1.2-.4 2.9-.3 5.7.1 8.3-3.7 1.6-5.9-1.3-9.2-.4-.9.3-1.7.6-2.5 1" fill="currentColor" fill-opacity=".9"/>`, s),
  health: (s?: number) => wrap(
    `<path d="M9.2 3.6h5.4v5.6h5.6v5.4h-5.6v5.8H9.2v-5.8H3.6V9.2h5.6z" fill="currentColor" fill-opacity=".9"/>`, s),
  tiles: (s?: number) => wrap(
    `<path d="M3.8 3.9h7v7h-7zM13.3 4h6.9v6.9h-6.9zM3.9 13.3h6.9v6.9H3.9z"/>
     <path d="M13.4 13.4h6.8v6.8h-6.8z" fill="currentColor"/>`, s),
  play: (s?: number) => wrap(`<path d="M7.6 4.6c4 2.3 7.6 4.6 11 7.2-3.4 2.6-7 5-11 7.4-.3-4.8-.3-9.8 0-14.6z" fill="currentColor"/>`, s),
  infinity: (s?: number) => wrap(
    `<path d="M12 12c-2-2.6-3.6-4.2-5.8-4.2C3.9 7.8 2.6 9.8 2.6 12s1.3 4.2 3.6 4.2c2.2 0 3.8-1.6 5.8-4.2s3.6-4.2 5.8-4.2c2.3 0 3.6 2 3.6 4.2s-1.3 4.2-3.6 4.2c-2.2 0-3.8-1.6-5.8-4.2z"/>`, s),
  sliders: (s?: number) => wrap(
    `<path d="M4 6.5h9.5M17.5 6.5H20M4 17.5h2.6M10.6 17.5H20"/>
     <circle cx="15.5" cy="6.5" r="2.1" fill="currentColor"/><circle cx="8.6" cy="17.5" r="2.1" fill="currentColor"/>`, s),
  gear: (s?: number) => wrap(
    `<path d="M12 8.6a3.4 3.4 0 1 1-.1 6.8 3.4 3.4 0 0 1 .1-6.8z"/>
     <path d="M12 2.8l1.4 2.5 2.8-.6.5 2.8 2.7 1-.9 2.7 2 2-2.3 1.7.5 2.8-2.8.4-1.1 2.6-2.6-1.2-2.4 1.6-1.4-2.5-2.8.2-.2-2.8-2.5-1.4 1.4-2.4-1.5-2.4 2.6-1.1.2-2.8 2.8.4z"/>`, s),
  trophy: (s?: number) => wrap(
    `<path d="M7.4 3.8h9.2c.2 4.3-.6 8.5-4.6 9.3-4-.8-4.8-5-4.6-9.3z" fill="currentColor" fill-opacity=".25"/>
     <path d="M7.4 5.4H4.2c0 2.6 1.3 4.2 3.7 4.6M16.6 5.4h3.2c0 2.6-1.3 4.2-3.7 4.6M12 13.2v3.6M8.2 20.4c.6-2.3 1.9-3.5 3.8-3.6 1.9.1 3.2 1.3 3.8 3.6z"/>`, s),
  back: (s?: number) => wrap(`<path d="M14.6 5.2c-2.6 2.2-4.6 4.4-6.4 6.8 1.8 2.4 3.8 4.6 6.4 6.8"/>`, s),
  close: (s?: number) => wrap(`<path d="M6 6.2c4 3.9 8 7.7 12 11.6M18 6c-4 4-8 8-11.9 12"/>`, s),
  pause: (s?: number) => wrap(`<path d="M8.4 5.2v13.6M15.6 5.2v13.6" stroke-width="3.2"/>`, s),
  sound: (s?: number) => wrap(
    `<path d="M4 9.4h3.6L12.4 5v14l-4.8-4.4H4z" fill="currentColor" fill-opacity=".3"/>
     <path d="M15.6 9c1.2 1.9 1.2 4.1 0 6M18.4 6.4c2.6 3.6 2.6 7.6 0 11.2"/>`, s),
  star: (s?: number, filled = true) => wrap(
    `<path d="M12 3.4l2.5 5.4 5.8.6-4.3 4 1.2 5.8L12 16.3l-5.2 2.9 1.2-5.8-4.3-4 5.8-.6z" ${filled ? 'fill="currentColor"' : ''}/>`, s),
  eye: (s?: number) => wrap(
    `<path d="M2.6 12c2.6-4.2 5.8-6.2 9.4-6.2s6.8 2 9.4 6.2c-2.6 4.2-5.8 6.2-9.4 6.2S5.2 16.2 2.6 12z"/>
     <circle cx="12" cy="12" r="3" fill="currentColor"/>`, s),
  user: (s?: number) => wrap(
    `<path d="M8.4 4.4h7.2v7.2H8.4z"/><path d="M5.2 20.4c.4-4.4 2.8-6.6 6.8-6.6s6.4 2.2 6.8 6.6z"/>`, s),
  globe: (s?: number) => wrap(
    `<path d="M12 3.2c4.9 0 8.8 3.9 8.8 8.8s-3.9 8.8-8.8 8.8-8.8-3.9-8.8-8.8 3.9-8.8 8.8-8.8z"/>
     <path d="M3.4 12h17.2M12 3.4c-2.6 2.8-3.6 5.6-3.6 8.6s1 5.8 3.6 8.6M12 3.4c2.6 2.8 3.6 5.6 3.6 8.6s-1 5.8-3.6 8.6"/>`, s),
  book: (s?: number) => wrap(
    `<path d="M4.2 5.2c2.8-.8 5.4-.4 7.8 1.4v13.2c-2.4-1.8-5-2.2-7.8-1.4z"/><path d="M19.8 5.2c-2.8-.8-5.4-.4-7.8 1.4v13.2c2.4-1.8 5-2.2 7.8-1.4z"/>`, s),
  jump: (s?: number) => wrap(`<path d="M5.4 15.6c2.4-3 4.6-5.6 6.6-8.6 2 3 4.2 5.6 6.6 8.6"/><path d="M8 20h8"/>`, s),
  menu: (s?: number) => wrap(`<path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>`, s),
  chat: (s?: number) => wrap(
    `<path d="M4.4 5.4h15.2v10.2H11l-4.4 3.6v-3.6H4.4z"/><path d="M8 9.6h8M8 12.4h5"/>`, s),
  check: (s?: number) => wrap(`<path d="M5.2 12.6l4.4 4.2 9.2-9.6" stroke-width="3"/>`, s),
  people: (s?: number) => wrap(
    `<path d="M9 4.6h4.4V9H9z"/><path d="M5 18.6c.3-3.6 2.2-5.4 6.2-5.4s5.9 1.8 6.2 5.4z"/><path d="M16.2 5.8h3v3h-3zM18.4 12.6c1.6.4 2.4 1.8 2.6 4"/>`, s),
  lock: (s?: number) => wrap(`<path d="M5.6 10.6h12.8v9.4H5.6z" fill="currentColor" fill-opacity=".25"/><path d="M8.4 10.4V7.8c0-2.4 1.5-3.8 3.6-3.8s3.6 1.4 3.6 3.8v2.6"/>`, s),
};

export function stars(n: number, max = 3): string {
  let s = '';
  for (let i = 0; i < max; i++) s += `<span class="star ${i < n ? 'on' : 'off'}">${icon.star(14, i < n)}</span>`;
  return s;
}
