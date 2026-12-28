// The view of the field: which part of the world is on screen. This is the only place that holds
// the view's position and zoom. Screen positions are fractions of the drawn field, from 0 to 1.

export const MAX_ZOOM = 8;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createCamera(worldW, worldH, maxZoom = MAX_ZOOM) {
  // The visible rectangle in world units. It never leaves the world.
  const view = { x: 0, y: 0, w: worldW, h: worldH };
  let zoom = 1;

  function place(x, y) {
    view.x = clamp(x, 0, worldW - view.w);
    view.y = clamp(y, 0, worldH - view.h);
  }

  function screenToWorld(fx, fy) {
    return { x: view.x + fx * view.w, y: view.y + fy * view.h };
  }

  return {
    view,
    get zoom() {
      return zoom;
    },
    screenToWorld,
    worldToScreen(x, y) {
      return { x: (x - view.x) / view.w, y: (y - view.y) / view.h };
    },
    /** Zoom by `factor`, keeping the world point under (fx, fy) where it is. */
    zoomAt(fx, fy, factor) {
      const at = screenToWorld(fx, fy);
      zoom = clamp(zoom * factor, 1, maxZoom);
      view.w = worldW / zoom;
      view.h = worldH / zoom;
      place(at.x - fx * view.w, at.y - fy * view.h);
    },
    /** Move the drawing by a fraction of the field, as a drag does. */
    pan(dfx, dfy) {
      place(view.x - dfx * view.w, view.y - dfy * view.h);
    },
    /** Move the view just far enough to show a world point. */
    reveal(x, y) {
      place(clamp(view.x, x - view.w * 0.95, x - view.w * 0.05), clamp(view.y, y - view.h * 0.95, y - view.h * 0.05));
    },
    reset() {
      zoom = 1;
      view.w = worldW;
      view.h = worldH;
      place(0, 0);
    },
  };
}
