// The home page's only script: the recording and its button. It draws nothing and runs no loop.
(() => {
  const figure = document.querySelector(".shot");
  const video = document.getElementById("demo");
  const still = document.getElementById("still");
  const button = document.getElementById("demo-button");
  const media = (query) => window.matchMedia(query).matches;
  const calm = () => media("(prefers-reduced-motion: reduce)");
  const saving = () => Boolean(navigator.connection?.saveData) || media("(prefers-reduced-data: reduce)");
  let loaded = false;

  function label() {
    button.textContent = video.paused ? "Play recording" : "Pause recording";
  }

  // The sources are added here and nowhere else, so nothing is fetched before this runs.
  function load() {
    if (loaded) return;
    loaded = true;
    const theme = media("(prefers-color-scheme: dark)") ? "dark" : "light";
    for (const [ext, type] of [["mp4", "video/mp4"], ["webm", "video/webm"]]) {
      const source = document.createElement("source");
      source.src = `./media/demo-${theme}.${ext}`;
      source.type = type;
      video.append(source);
    }
    video.load();
  }

  function play() {
    load();
    video.muted = true;
    // A browser may refuse (iPhone in Low Power Mode does). The button then stays on "Play".
    return video.play()?.catch(label);
  }

  video.addEventListener("playing", () => {
    figure.classList.add("is-recording");
    label();
  });
  video.addEventListener("pause", label);
  button.addEventListener("click", () => (video.paused ? play() : video.pause()));
  button.hidden = false;

  // tools/gate/browser-check.mjs waits for this.
  const ready = () => (document.documentElement.dataset.ready = "yes");
  if (figure.dataset.autoplay !== "yes" || calm() || saving()) return void ready();
  // Not before the still picture is on screen: the page has loaded, the picture is decoded, a frame
  // has been drawn, and a moment has passed for the screen to show it.
  const loadedPage = new Promise((resolve) => {
    if (document.readyState === "complete") resolve();
    else window.addEventListener("load", resolve, { once: true });
  });
  loadedPage
    .then(() => still.decode?.().catch(() => {}))
    .then(() => requestAnimationFrame(() => setTimeout(() => Promise.resolve(play()).then(ready), 300)));
})();
