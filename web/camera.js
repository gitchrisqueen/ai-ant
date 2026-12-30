// The view of the field: which part of the world is on screen. This is the only place that holds
// the view's position and zoom. Screen positions are fractions of the drawn field, from 0 to 1.

export const MAX_ZOOM = 8;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function createCamera(fullW, fullH, maxZoom = MAX_ZOOM) {
  // The part of the field that holds a world: all of it, unless a smaller world is being shown.
  let worldW = fullW;
  let worldH = fullH;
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
    get world() {
      return { w: worldW, h: worldH };
    },
    /** Show a world of this size, from its upper left corner, or with no size the whole field again. */
    resize(width = fullW, height = fullH) {
      [worldW, worldH] = [width, height];
      this.reset();
    },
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

// Following an inspected ant. Only the view moves: the world never hears of it.

const GLIDE = 0.15; // the part of the way to the ant that the view covers in one drawn frame

/**
 * The view for the next drawn frame. The ant is kept in the middle half of the picture, except where
 * the edge of the field stops the view. With `steps` (reduce motion) the view stays still until the
 * ant leaves the middle half, then jumps to it. At 1x nothing moves.
 */
export function followView(ant, view, zoom, field, steps = false) {
  if (!(zoom > 1)) return view;
  const along = (at, from, size, end) => {
    const middle = at - size / 2;
    let to;
    if (steps) to = Math.abs(middle - from) > size / 4 ? middle : from;
    else to = clamp(from + (middle - from) * GLIDE, middle - size / 4, middle + size / 4);
    return clamp(to, 0, end - size);
  };
  return { x: along(ant.x, view.x, view.w, field.w), y: along(ant.y, view.y, view.h, field.h), w: view.w, h: view.h };
}

/** Whether the view is following the inspected ant, and what to say when that starts or stops. */
export function createFollow() {
  let wanted = true;
  let followed = 0; // the ant id, or 0
  return {
    get wanted() {
      return wanted;
    },
    get active() {
      return followed > 0;
    },
    /** A newly inspected ant, or "Follow ant". */
    start() {
      wanted = true;
    },
    /** "Stop following", or the view moved by hand. */
    letGo() {
      wanted = false;
    },
    /** Takes the inspected ant's id (or less than 1) and the zoom. Returns a message once, else "". */
    update(id, zoom) {
      const next = wanted && id > 0 && zoom > 1 ? id : 0;
      if (next === followed) return "";
      followed = next;
      return next ? `Following ant ${next}.` : "Stopped following.";
    },
  };
}

/**
 * Two fingers as { x, y, gap }: their midpoint and distance. True once they have moved the view by
 * hand. A pinch moves the midpoint too, but by less than it changes the distance.
 */
export function isTwoFingerDrag(from, to) {
  const moved = Math.hypot(to.x - from.x, to.y - from.y);
  return moved > 12 && moved > Math.abs(to.gap - from.gap);
}
