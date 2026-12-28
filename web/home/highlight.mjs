// A small TextMate grammar runner for the home page's code excerpts, so the build needs no packages.
// It covers what Blood's grammar uses: match, begin/end, captures, include and contentName.
// The grammar is vendored in ./vendor/blood/ and is Blood's own (MIT, see the LICENSE beside it).

const escapeHtml = (text) => text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);

// Scope prefix to CSS class. The most specific (innermost) scope that matches wins.
const CLASSES = [
  ["comment", "c"],
  ["string", "s"],
  ["constant", "n"],
  ["keyword", "k"],
  ["storage", "k"],
  ["support", "t"],
  ["entity.name.type", "t"],
  ["entity.name.function", "f"],
];

function classOf(scopes) {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const found = CLASSES.find(([prefix]) => scopes[i] === prefix || scopes[i].startsWith(`${prefix}.`));
    if (found) return found[1];
  }
  return "";
}

/** Returns a function that turns source text into HTML with one <span> per coloured run. */
export function createHighlighter(grammar) {
  const compiled = new Map();
  const regex = (source) => {
    if (!compiled.has(source)) compiled.set(source, new RegExp(source, "dg"));
    return compiled.get(source);
  };

  // The rules a list of patterns stands for, with every include followed.
  function expand(patterns, seen = new Set()) {
    return patterns.flatMap((rule) => {
      if (rule.include) {
        if (seen.has(rule.include)) return [];
        seen.add(rule.include);
        if (rule.include === "$self") return expand(grammar.patterns, seen);
        const target = grammar.repository[rule.include.slice(1)];
        if (!target) throw new Error(`Grammar includes a missing rule: ${rule.include}`);
        return expand([target], seen);
      }
      if (rule.match || rule.begin) return [rule];
      return expand(rule.patterns ?? [], seen);
    });
  }

  function search(source, line, from) {
    const re = regex(source);
    re.lastIndex = from;
    return re.exec(line);
  }

  return function highlight(code) {
    let stack = [{ rules: expand(grammar.patterns), end: null, scopes: [] }];

    return code
      .split("\n")
      .map((line) => {
        const classes = new Array(line.length).fill("");
        const paint = (from, to, scopes) => classes.fill(classOf(scopes), from, to);
        const paintMatch = (m, captures, scopes) => {
          paint(m.index, m.index + m[0].length, scopes);
          for (const [group, capture] of Object.entries(captures ?? {})) {
            const range = m.indices[Number(group)];
            if (range && capture.name) paint(range[0], range[1], [...scopes, capture.name]);
          }
        };

        let pos = 0;
        let idle = 0;
        while (pos <= line.length) {
          const context = stack[stack.length - 1];
          // The earliest match wins. On a tie the closing pattern goes first, then grammar order.
          let best = context.end ? search(context.end, line, pos) : null;
          let rule = null;
          for (const candidate of context.rules) {
            const m = search(candidate.match ?? candidate.begin, line, pos);
            if (m && (!best || m.index < best.index)) {
              best = m;
              rule = candidate;
            }
          }
          if (!best) break;
          paint(pos, best.index, context.scopes);
          const next = best.index + best[0].length;

          if (!rule) {
            paintMatch(best, context.endCaptures, context.outer);
            stack = stack.slice(0, -1);
          } else if (rule.match) {
            const scopes = rule.name ? [...context.scopes, rule.name] : context.scopes;
            paintMatch(best, rule.captures, scopes);
          } else {
            const outer = rule.name ? [...context.scopes, rule.name] : context.scopes;
            paintMatch(best, rule.beginCaptures ?? rule.captures, outer);
            stack = [
              ...stack,
              {
                rules: expand(rule.patterns ?? []),
                end: rule.end,
                endCaptures: rule.endCaptures ?? rule.captures,
                outer,
                scopes: rule.contentName ? [...outer, rule.contentName] : outer,
              },
            ];
          }

          // An empty match may open or close a context, but must not repeat for ever.
          idle = next === pos ? idle + 1 : 0;
          if (idle > 8 || (next === pos && rule?.match)) {
            paint(pos, pos + 1, stack[stack.length - 1].scopes);
            pos += 1;
            idle = 0;
          } else {
            pos = next;
          }
        }
        paint(pos, line.length, stack[stack.length - 1].scopes);

        let html = "";
        for (let start = 0; start < line.length; ) {
          let end = start + 1;
          while (end < line.length && classes[end] === classes[start]) end++;
          const text = escapeHtml(line.slice(start, end));
          html += classes[start] ? `<span class="${classes[start]}">${text}</span>` : text;
          start = end;
        }
        return html;
      })
      .join("\n");
  };
}
