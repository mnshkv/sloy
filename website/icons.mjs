// Use the same stroke widths and optical size in the header, menus and code controls.
const paths = {
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  northeast: 'M5 19 19 5M6 5h13v13',
  back: 'm15 5-7 7 7 7',
  next: 'm9 5 7 7-7 7',
  more: 'm5 9 7 7 7-7',
  close: 'm5 5 14 14M5 19 19 5',
  menu: 'M4 7h16M4 17h16',
  moon: 'M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  search: 'M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5',
  copy: 'M10 8h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Zm5-3a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2',
  check: 'm4 12 5 5L20 6',
  code: 'm7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  reset: 'M4 10a8.4 8.4 0 1 1 1 7M4 4v6h6',
  link: 'm10 13 4-4m-6 1-2.5 2.5a4.25 4.25 0 0 0 6 6L14 16m2-2 2.5-2.5a4.25 4.25 0 0 0-6-6L10 8',
  layers: 'M12 2 2 7.5l10 5.4 10-5.4L12 2ZM2 12l10 5.5L22 12M2 16.5 12 22l10-5.5',
  book: 'M12 6C9 3 5 3 2 4v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-3-1-7-1-10 2v14',
  play: 'M6 4l14 8-14 8Z',
  page: 'M7 2.5h10a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM10 18.5h4',
  stack:
    'M7 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 8h6m-3-3 3 3-3 3M2 17V5a3 3 0 0 1 3-3h12',
  split: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm4.5 0v16',
  tabs: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 15h18m-12 0v5m6-5v5',
  note: 'M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6M10 10l8-8 4 4-8 8-5 1Z',
  counter: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM8 12h8m-4-4v8',
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1',
  terminal: 'm4 6 6 6-6 6m9 0h7',
  dot: 'M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  laptop: 'M5 4h14a1 1 0 0 1 1 1v11H4V5a1 1 0 0 1 1-1Zm-3 16h20',
  palette:
    'M21 12a9 9 0 1 0-9 9h1a2 2 0 0 0 1-3.7 1.85 1.85 0 0 1 1-3.4h3A2.8 2.8 0 0 0 21 12ZM7 12h.2M10 8h.2M15 8h.2',
  enter: 'M20 5v10H4m5 5-5-5 5-5',
}
export const icon = (name, size = 18) => {
  if (!paths[name]) throw Error('Unknown icon ' + name)
  return `<svg class="ic" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="${paths[name]}"/></svg>`
}
export const logo = `<svg class="logo" width="33" height="34" viewBox="0 0 40 42" fill="none" aria-hidden="true">
 <path fill="#91CFFF" d="M2 28.5 18 20q2-1 4 0l16 8.5q3 1.5 0 3L22 40q-2 1-4 0L2 31.5q-3-1.5 0-3Z"/>
 <path fill="#7892FF" d="M2 19.5 18 11q2-1 4 0l16 8.5q3 1.5 0 3L22 31q-2 1-4 0L2 22.5q-3-1.5 0-3Z"/>
 <path fill="#3859F1" d="M2 10.5 18 2q2-1 4 0l16 8.5q3 1.5 0 3L22 22q-2 1-4 0L2 13.5q-3-1.5 0-3Z"/></svg>`
export const github = `<svg class="ic" width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 .6a11.7 11.7 0 0 0-3.7 22.8c.6.1.8-.25.8-.56v-2.25c-3.33.72-4.04-1.41-4.04-1.41-.55-1.39-1.33-1.76-1.33-1.76-1.08-.74.08-.73.08-.73 1.2.08 1.83 1.24 1.83 1.24 1.06 1.83 2.78 1.3 3.46 1 .11-.77.41-1.3.75-1.6-2.66-.3-5.46-1.33-5.46-5.91 0-1.31.47-2.38 1.24-3.21-.13-.31-.54-1.53.11-3.18 0 0 1.01-.32 3.31 1.22a11.6 11.6 0 0 1 6.02 0c2.3-1.54 3.31-1.22 3.31-1.22.65 1.65.24 2.72.24 3.21 0 4.59-2.8 5.6-5.47 5.9.43.37.81 1.1.81 2.22v3.27c0 .32.21.68.82.56A11.7 11.7 0 0 0 12 .6Z"/></svg>`
