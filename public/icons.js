const paths = {
  eye: 'M2 12Q12-4 22 12Q12 28 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff: 'M3 3l18 18M9 5q8-2 13 7l-3 4M5 8l-3 4q6 10 14 6M10 10a3 3 0 0 0 4 4',
  guitar: 'M12 9 18 3l3-1 1 1-1 3-6 6M11 10Q10 8 12 6C6 7 9 11 5 12c-5 1-3 6-1 8s7 4 8-1c1-4 4-1 6-6q-3 2-5 0ZM7 15l2 2m0-5 3 3',
  help: 'M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14m0 3v.2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  person: 'M16 21H3v-2a6.5 5 0 0 1 13 0z M13.5 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M19 7v6m-3-3h6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  key: 'M11 16a5.6 5.6 0 1 1-3-4L18 2h4v4l-2 2h-3v3h-3zM6.5 17.6h.1',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14q2 0 2 2v7q0 2-2 2H5q-2 0-2-2v-7q0-2 2-2M12 14v3',
  user: 'M21 21a9 7 0 0 0-18 0M16.5 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0',
  mail: 'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2M2 6l10 8 10-8',
  music: 'M9 17V5l12-3v12M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M21 14a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  people: 'M15 21a6 6 0 0 0-12 0M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 5a4 4 0 0 1 0 7m0 3q5 1 5 6',
  refresh: 'M21 4v6h-6M3 20v-6h6M4 9a9 9 0 0 1 17 1M3 14a9 9 0 0 0 17 1',
  image:
    'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M3 17l6-6 4 4 3-3 5 5M17 7a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  close: 'M6 6l12 12M6 18 18 6',
  play: 'M6 4v16l14-8Z',
  check: 'M4 12l5 5L20 6',
  calendar: 'M4 5h16v16H4zM8 3v5m8-5v5M4 11h16',
}
export const icon = (k) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  paths[k] +
  '"/></svg>'
