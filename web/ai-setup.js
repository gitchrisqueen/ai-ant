// In a fold of its own for each colony: copy the instructions for an AI assistant, and use the answer it gives.
// The answer and every name in it are a stranger's text, so they only ever go in as text. Nothing is sent anywhere.

/**
 * `setup` is arena/setup.js. `useEntry(side, entry)` puts the entry into that colony's setup.
 * `isStandin`: the engine did not load, so no match can be played. `strategyText` is the text to copy, strategy-rules.txt:
 * without it the button copies the older, shorter text of format 1, and says so.
 */
export function mountAiSetup(options) {
  for (const side of ["a", "b"]) {
    try {
      mountColony(side, options);
    } catch (err) {
      // The block stays hidden, and the rest of the Arena goes on without it.
      console.error(`The block "Let your AI set it up" of colony ${side.toUpperCase()} is not shown:`, err);
    }
  }
}

function mountColony(side, { setup, checkEntry, useEntry, isStandin = false, strategyText = "" }) {
  const el = (id) => document.getElementById(id);
  const colony = side.toUpperCase();
  const block = el(`arena-ai-${side}`);
  const rules = el(`arena-ai-rules-${side}`);
  const answer = el(`arena-ai-answer-${side}`);
  const out = el(`arena-ai-out-${side}`);
  const picker = el(`arena-select-${side}`);
  let own = null; // the picker's line for the AI's setup, until another one is picked
  const say = (kind, text) => {
    out.dataset.kind = kind;
    out.textContent = text;
  };

  // Without strategy-rules.txt the older text is copied, and the visitor is told which one they have.
  const older = strategyText ? "" : " This is an older, shorter text: the full one did not load. Reload the page to try again.";

  el(`arena-ai-copy-${side}`).addEventListener("click", async () => {
    const text = strategyText || setup.rulesText();
    try {
      await navigator.clipboard.writeText(text);
      rules.hidden = true;
      say("", `Copied. Paste it into any AI assistant, then paste its answer below.${older}`);
    } catch {
      rules.value = text;
      rules.hidden = false;
      rules.focus();
      rules.select();
      rules.scrollTop = 0; // selecting it all scrolls to the end
      say("", `This browser did not let the page copy. Copy the text in the box by hand.${older}`);
    }
  });

  el(`arena-ai-use-${side}`).addEventListener("click", () => {
    const result = setup.convertAnswer(answer.value, checkEntry);
    if (!result.ok) {
      say("bad", `Not used. Colony ${colony} is as it was. Send this to your AI:\n${result.errors.join("\n")}`);
      return;
    }
    const { entry, defaulted } = result;
    useEntry(side, entry);
    rules.hidden = true;
    own?.remove();
    own = document.createElement("option");
    own.value = "ai";
    own.textContent = `${entry.name} (from your AI)`;
    picker.append(own);
    picker.value = "ai";
    const loaded = isStandin
      ? `“${entry.name}” is a valid setup, now in Colony ${colony}. It cannot be played: the ant engine did not load.`
      : `Loaded “${entry.name}” into Colony ${colony}. Press Watch match.`;
    const lines = [loaded, `Numbers: ${setup.numbersOf(entry).join(", ")}.`];
    if (defaulted.length) lines.push(`Left out, so the default is used: ${defaulted.join(", ")}.`);
    const reason = entry.notes ?? entry.why;
    if (reason) lines.push(`The AI’s reason: ${reason}`);
    say("", lines.join("\n"));
    if (!isStandin) out.append(watchLink());
  });

  // The Watch match button can be far above this message. arena-view.js takes the visitor there.
  function watchLink() {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "primary-btn arena-ai-go";
    link.textContent = "Go to Watch match";
    link.setAttribute?.("data-goto-watch", "");
    return link;
  }

  picker.addEventListener("change", () => {
    own?.remove();
    own = null;
    rules.hidden = true;
    say("", "");
  });
  // After a change by hand the setup is no longer what the AI sent, and the message no longer lists its numbers.
  const sliders = ["speed", "outside", "brood"].map((key) => el(`arena-slider-${side}-${key}`));
  for (const control of [el(`arena-json-${side}`), ...sliders]) {
    control.addEventListener("input", () => {
      if (own) own.textContent = "Edited by hand";
      say("", "");
    });
  }
  block.hidden = false;
}
