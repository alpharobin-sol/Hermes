// Where a sidebar keeps its state on this device: folded to the rail or not, and which sections are closed.
export const sidebarStorageKey = (name: string) => `hermes.sidebar.${name}`

// A page rendered on the server (Docs) puts this script right after the sidebar's HTML. It runs before the first
// paint and puts back a folded sidebar and closed sections, so nothing shifts once React starts. The sidebar then
// reads the same key and keeps the attributes as they are.
export function sidebarRestoreScript(name: string, id: string) {
  const key = JSON.stringify(sidebarStorageKey(name))
  return `try{var s=JSON.parse(localStorage.getItem(${key})||"{}"),e=document.getElementById(${JSON.stringify(id)});if(e){if(s.rail===true)e.setAttribute("data-rail","");(Array.isArray(s.closed)?s.closed:[]).forEach(function(c){var x=e.querySelector('[data-sb-section="'+String(c).replace(/[^a-z0-9-]/g,"")+'"]');if(x)x.setAttribute("data-closed","")})}}catch(_){}`
}
