// In each colony's setup fold: copy the rules for an AI assistant, and use the answer it gives.
// The answer and every name in it are a stranger's text, so they only ever go in as text. Nothing is sent anywhere.

/**
 * `setup` is arena/setup.js. `useEntry(side, entry)` puts the entry into that colony's setup.
 * `isStandin`: the engine did not load, so no match can be played.
 */
export function mountAiSetup({ setup, checkEntry, useEntry, isStandin = false }) {
  const el = (id) => document.getElementById(id);
  for (const side of ["a", "b"]) {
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

    el(`arena-ai-copy-${side}`).addEventListener("click", async () => {
      const text = setup.rulesText();
      try {
        await navigator.clipboard.writeText(text);
        rules.hidden = true;
        say("good", "Copied. Paste it into any AI assistant, then paste its answer below.");
      } catch {
        rules.value = text;
        rules.hidden = false;
        rules.select();
        say("", "This browser did not let the page copy. Copy the text in the box by hand.");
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
      if (entry.notes) lines.push(`The AI’s reason: ${entry.notes}`);
      say("good", lines.join("\n"));
    });

    picker.addEventListener("change", () => {
      own?.remove();
      own = null;
      say("", "");
    });
    block.hidden = false;
  }
}
