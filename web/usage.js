// Counts a few actions and errors on the published page. docs/usage-data.md lists all of it.
// No library, no cookies, nothing stored in the browser. Every value sent comes from a fixed list or is a
// number, except the version and the file name of one of the page's own scripts.

// The PostHog project key. It is public by design: it can add counts but not read them.
// Without it, nothing is sent. The secret scan is told to let this one line through.
const PROJECT_KEY = "phc_5L33eLHs4pJxToLgd4tJS6iho0fYekyq2uaMcKk1ipt"; // gitleaks:allow
const ENDPOINT = "https://us.i.posthog.com/i/v0/e/";
const HOST = "gitchrisqueen.github.io";
const ROOT_PATH = "/ai-ant/";
// The same word for every visitor, so that no two visits can be told apart or linked.
const EVERYONE = "visitor";

const MAX_REQUESTS = 20;
const MAX_ERRORS = 5;
const WATCHED_MS = 60000;
const SAMPLE_MS = 30000;
const LONGEST_FRAME_MS = 1000; // a longer gap means the page was not running

export const NAMES = Object.freeze([
  "page opened",
  "colony watched",
  "setting changed",
  "tool used",
  "nest opened",
  "match run",
  "standings opened",
  "entry guide opened",
  "frame rate",
  "page error",
]);

const PAGES = ["home", "simulation", "arena"];
const VIEWS = ["flat", "3d"];
const TOOLS = ["food", "wall", "erase", "remove-ants", "wipe-scent", "spider"];
const LINKS = ["standings opened", "entry guide opened"];
const CHANGED = [
  "input-seed", "select-brain-0", "select-brain-1", "select-drawing", "select-scent-view", "slider-brush",
  "slider-key-1", "slider-key-2", "slider-key-3", "slider-key-4", "slider-key-5", "slider-key-6", "slider-key-7",
];
const PRESSED = [
  ["#btn-random-seed", "btn-random-seed"],
  ["#btn-col-1", "btn-col-1"],
  ["#btn-col-2", "btn-col-2"],
  ["#btn-theme", "btn-theme"],
  ["[data-speed]", "speed"],
  ["[data-strat-mode]", "strategist"],
  [".nest-dig", "dig"],
];
const KINDS = [
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError", "URIError", "EvalError", "AggregateError",
  "CompileError", "LinkError", "RuntimeError", "AbortError", "DataCloneError", "InvalidStateError",
  "NotAllowedError", "NotSupportedError", "QuotaExceededError", "SecurityError",
];
// A message can hold pasted text, so one is sent only when it is exactly one of these.
const MESSAGES = [
  "Failed to fetch",
  "Load failed",
  "NetworkError when attempting to fetch resource.",
  "ResizeObserver loop completed with undelivered notifications.",
  "ResizeObserver loop limit exceeded",
  "Maximum call stack size exceeded",
  "Out of memory",
  "Script error.",
  "memory access out of bounds",
  "unreachable",
];

// The same entry gives the same text, whatever the order of its keys.
const canonical = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort()) : v,
  );

function allowed({ location, navigator }, key) {
  return (
    Boolean(key) &&
    location.protocol === "https:" &&
    location.hostname === HOST &&
    location.pathname.startsWith(ROOT_PATH) &&
    navigator.globalPrivacyControl !== true &&
    navigator.doNotTrack !== "1" &&
    navigator.webdriver !== true
  );
}

/** `env` is the browser: { location, navigator, document, window, fetch }. Tests pass their own. */
export function createUsage(env, key = PROJECT_KEY) {
  let on = false;
  try {
    on = allowed(env, key);
  } catch {
    // Not a browser
  }

  const sent = new Set();
  const errors = new Set();
  const open = new Set(); // matches that have not ended
  let shippedEntries = new Set();
  let requests = 0;
  let version = null;
  let last = null;
  let watched = 0;
  const frames = [];
  let sampled = 0;

  // Nothing here may reach the page, and above all not its error handling.
  const quietly = (fn) => (...args) => {
    try {
      return fn(...args);
    } catch {
      return undefined;
    }
  };

  function readVersion() {
    const { pathname, href } = env.location;
    const file = pathname.startsWith(`${ROOT_PATH}simulation`) ? "./version.json" : "./simulation/version.json";
    return Promise.resolve()
      .then(() => env.fetch(new URL(file, href).href, { credentials: "omit" }))
      .then((response) => response.json())
      .then((found) => (/^[\w.+-]{1,40}$/.test(found?.version) ? found.version : "unknown"))
      .catch(() => "unknown");
  }

  function send(name, properties = {}, once = name) {
    if (!on || sent.has(once) || requests >= MAX_REQUESTS) return;
    sent.add(once);
    requests++;
    version ??= readVersion();
    version
      .then((found) =>
        // A plain text body needs no preflight. PostHog reads it as JSON.
        env.fetch(ENDPOINT, {
          method: "POST",
          keepalive: true,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          body: JSON.stringify({
            api_key: key,
            event: name,
            distinct_id: EVERYONE,
            properties: { ...properties, version: found, $process_person_profile: false, $geoip_disable: true },
          }),
        }),
      )
      .catch(() => {}); // no retry and no queue
  }

  // The file and line of the first place in one of the page's own scripts.
  function ownPlace(url, line) {
    const { origin } = env.location;
    const found = new URL(url);
    const file = found.pathname.split("/").at(-1);
    if (found.origin !== origin || !found.pathname.startsWith(ROOT_PATH) || !/^[\w.-]{1,60}\.m?js$/.test(file)) {
      return null;
    }
    return { file, line: Number(line) | 0 };
  }

  function placeInStack(error) {
    let stack = String(error?.stack ?? "");
    // Some browsers start the stack with the message, which must not be read as a place.
    const message = String(error?.message ?? "");
    if (message && stack.includes(message)) stack = stack.slice(stack.lastIndexOf(message) + message.length);
    for (const row of stack.split("\n")) {
      const at = row.match(/^(?:\s*at |[^@\n]*@).*?(https:\/\/[^\s()]+):(\d+):\d+\)?$/);
      const place = at && ownPlace(at[1], at[2]);
      if (place) return place;
    }
    return null;
  }

  function report(error, event) {
    const url = event?.filename;
    // An error in someone else's script, such as a browser extension, is not the page's.
    if (url && new URL(url).origin !== env.location.origin) return;
    const place = (url ? ownPlace(url, event.lineno) : null) ?? placeInStack(error);
    const kind = KINDS.includes(error?.name) ? error.name : "Error";
    const message = String(error?.message ?? event?.message ?? "");
    const properties = { kind, ...place, ...(MESSAGES.includes(message) ? { message } : {}) };
    const same = JSON.stringify(properties);
    if (errors.has(same) || errors.size >= MAX_ERRORS) return;
    errors.add(same);
    send("page error", properties, `page error ${same}`);
  }

  const usage = {
    names: NAMES,
    opened: quietly((page) => {
      if (PAGES.includes(page)) send("page opened", { page }, `page opened ${page}`);
    }),
    tool: quietly((tool) => {
      if (TOOLS.includes(tool)) send("tool used", { tool });
    }),
    nest: quietly((view) => {
      if (VIEWS.includes(view)) send("nest opened", { view }, `nest opened ${view}`);
    }),
    setting: quietly((setting) => {
      if (CHANGED.includes(setting) || PRESSED.some(([, name]) => name === setting)) {
        send("setting changed", { setting });
      }
    }),
    link: quietly((name) => {
      if (LINKS.includes(name)) send(name);
    }),
    /** The setups that come with the page, to tell them from pasted or changed ones. */
    shipped: quietly((entries) => {
      shippedEntries = new Set(entries.map(canonical));
    }),
    /** A match starts. Call what it returns with true when it ends, or false when it is left. */
    match(entries) {
      let over = !on;
      let setups = "pasted";
      try {
        if (entries.every((entry) => shippedEntries.has(canonical(entry)))) setups = "shipped";
      } catch {
        // counted as pasted
      }
      const end = quietly((ended) => {
        if (over) return;
        over = true;
        open.delete(end);
        send("match run", { setups, ended: Boolean(ended) });
      });
      if (on) open.add(end);
      return end;
    },
    /** Once a frame while the field is drawn. */
    frame: quietly((now, running, quality, threeD) => {
      if (!on || watched >= WATCHED_MS) return;
      const took = last === null ? 0 : now - last;
      last = now;
      if (!running || env.document.visibilityState !== "visible" || took <= 0 || took > LONGEST_FRAME_MS) return;
      watched += took;
      if (watched >= WATCHED_MS) send("colony watched");
      if (sampled >= SAMPLE_MS) return;
      frames.push(took);
      sampled += took;
      if (sampled < SAMPLE_MS) return;
      const middle = frames.sort((a, b) => a - b)[frames.length >> 1];
      const { screen } = env.window;
      const touch = env.window.matchMedia("(pointer: coarse)").matches;
      const device = !touch ? "desktop" : Math.min(screen.width, screen.height) < 600 ? "phone" : "tablet";
      send("frame rate", {
        fps: Math.round(1000 / middle),
        device,
        quality: quality === "light" ? "light" : "full",
        three_d: Boolean(threeD),
      });
      frames.length = 0;
    }),
    error: quietly((error) => {
      if (on) report(error);
    }),
  };

  if (on) {
    quietly(() => {
      env.window.addEventListener("error", quietly((event) => report(event.error, event)));
      env.window.addEventListener("unhandledrejection", quietly((event) => report(event.reason)));
      env.window.addEventListener("pagehide", () => [...open].forEach((end) => end(false)));
      // Capture, so that a control which stops the event is still counted. A script's own click is not.
      const onControl = (type, fn) =>
        env.document.addEventListener(type, quietly((event) => event.isTrusted !== false && fn(event.target)), true);
      onControl("change", (target) => {
        if (CHANGED.includes(target.id)) usage.setting(target.id);
      });
      onControl("click", (target) => {
        const pressed = PRESSED.find(([selector]) => target.closest(selector));
        if (pressed) usage.setting(pressed[1]);
        const link = target.closest("a[data-usage]");
        if (link) usage.link(link.getAttribute("data-usage"));
      });
    })();
  }

  return usage;
}

export const usage = createUsage({
  location: globalThis.location,
  navigator: globalThis.navigator,
  document: globalThis.document,
  window: globalThis.window,
  fetch: (url, options) => globalThis.fetch(url, options),
});
