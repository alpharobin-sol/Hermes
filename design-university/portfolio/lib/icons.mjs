// Hermes domain icons. 24 grid, 2px safe edge, 1.75 line, round ends. One rule holds the set together: a line drawing
// with exactly one solid part, and the solid part is the thing that moves, counts or decides.
const s = d => `<path d="${d}" fill="currentColor" stroke="none"/>`, l = d => `<path d="${d}"/>`, c = (x, y, r, solid) => `<circle cx="${x}" cy="${y}" r="${r}"${solid ? ' fill="currentColor" stroke="none"' : ''}/>`
export const ICONS = {
  route: ['Route', l('M5.5 15.5C5.5 11 18 13 18 5.5') + c(5.5, 18.3, 2.8) + c(18, 5.5, 3.2, true)],
  compare: ['Compare', l('M3 6H13M3 12H15M3 18H8') + c(18.6, 12, 3, true)],
  safety: ['Safety Score', c(12, 12, 9) + s('M12 12V6A6 6 0 1 1 6.3 13.85Z')],
  backing: ['Backing', l('M12 4V19.5M8 20H16M4.5 7.5H19.5M4.5 7.5L2.5 13.5M4.5 7.5L6.5 13.5M19.5 7.5L17.5 13.5M19.5 7.5L21.5 13.5M2 13.5C2.6 16 6.4 16 7 13.5') + s('M16.6 13H22.4C22 17 17 17 16.6 13Z')],
  deposit: ['Deposit', l('M3.5 13V17.5A3 3 0 0 0 6.5 20.5H17.5A3 3 0 0 0 20.5 17.5V13M12 3.5V9') + s('M12 15.5L7.4 9H16.6Z')],
  withdraw: ['Withdraw', l('M3.5 13V17.5A3 3 0 0 0 6.5 20.5H17.5A3 3 0 0 0 20.5 17.5V13M12 15.5V9.5') + s('M12 3L16.6 9.5H7.4Z')],
  split: ['Split', l('M12 15C12 10.5 5 12.5 5 4.5M12 15C12 10.5 19 12.5 19 4.5M2.5 7L5 4L7.5 7M16.5 7L19 4L21.5 7') + c(12, 17.5, 3.2, true)],
  reroute: ['Reroute', l('M3.5 7H9.5C15 7 13 17 18 17M3.5 17H8') + s('M22 17L16.8 20.4V13.6Z')],
  paywith: ['Pay with', c(8.5, 9, 5.5) + s('M16.2 9.7A5.5 5.5 0 1 1 9.8 16.2A7.6 7.6 0 0 0 16.2 9.7Z') + l('M8.5 6.8V11.2')],
  match: ['Match', l('M4 6H20M7 12H17') + s('M12 21L8.6 16.6H15.4Z')],
  exit: ['Exit', l('M14 20.5H5V9A7 7 0 0 1 14 2.6') + l('M10 12.5H16') + s('M21.5 12.5L15.8 16.3V8.7Z')],
  outflow: ['Outflow', l('M6 2.8H18M8 2.8C8 6 5.2 6.6 5.2 9.8C5.2 13 8.5 14.6 12 14.6S18.8 13 18.8 9.8C18.8 6.6 16 6 16 2.8') + s('M12 16.2C13.6 18.2 14.6 19.2 14.6 20.4A2.6 2.4 0 0 1 9.4 20.4C9.4 19.2 10.4 18.2 12 16.2Z')],
  watch: ['The watch', l('M2.5 12C6.5 5.5 17.5 5.5 21.5 12C17.5 18.5 6.5 18.5 2.5 12Z') + c(12, 12, 3, true)],
  alert: ['Alert', l('M5.5 5.5H18.5A2.5 2.5 0 0 1 21 8V16A2.5 2.5 0 0 1 18.5 18.5H5.5A2.5 2.5 0 0 1 3 16V8A2.5 2.5 0 0 1 5.5 5.5ZM4 7L12 12.5L20 7') + c(12, 13.4, 2.4, true)],
  depth: ['Swap depth', l('M3 4.5V20.5H21') + s('M5.5 18.5V14H9V11H13V8H17V5.5H20.5V18.5Z')],
  record: ['Track record', l('M4 3.5H20M4 20.5H20M7 7V17M17 7V17') + s('M10.4 7H13.6V17H10.4Z')],
}
export const iconSvg = (id, size = 24) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[id][1]}</svg>`
