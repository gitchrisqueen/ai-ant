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
    video.play()?.catch(label);
  }

  video.addEventListener("playing", () => {
    figure.classList.add("is-recording");
    label();
  });
  video.addEventListener("pause", label);
  button.addEventListener("click", () => (video.paused ? play() : video.pause()));
  button.hidden = false;

  if (figure.dataset.autoplay !== "yes" || calm() || saving()) return;
  // Wait until the still picture is on screen: decoded, then two frames later.
  const painted = still.decode ? still.decode().catch(() => {}) : Promise.resolve();
  painted.then(() => requestAnimationFrame(() => requestAnimationFrame(play)));
})();
