// Where an image fraction lands in a box, the way object-fit: cover and object-position place it, zoomed for the
// parallax. Shared by the hero's pins and the fresco engine, so the engine can load on its own after the page.
export function coverPoint(
  box: { w: number; h: number },
  image: { w: number; h: number },
  position: [number, number],
  fx: number,
  fy: number,
  zoom = 1
) {
  const s = Math.max(box.w / image.w, box.h / image.h) * zoom
  return {
    x: (box.w - image.w * s) * position[0] + fx * image.w * s,
    y: (box.h - image.h * s) * position[1] + fy * image.h * s,
  }
}
