// Models use square brackets for display math even when they omit the usual
// dollar delimiters. Recognize any TeX command or common math operator so
// simple expressions such as [x^2] and [f(x)\\approx 1] are covered too.
const LATEX_MARKER = /\\[a-zA-Z]+|[=^_]|(?:[+*/<>≤≥])/;

export function bracketedMath(markdown: string): string | undefined {
  const match = markdown.match(/^\s*\[\s*([\s\S]*?)\s*\]\s*$/);
  const formula = match?.[1].trim();
  return formula && LATEX_MARKER.test(formula) ? formula : undefined;
}

/** Convert standalone square-bracketed LaTeX blocks emitted by some models. */
export function normalizeMathMarkdown(markdown: string): string {
  const lines = markdown.split('\n');
  const output: string[] = [];
  let inFence = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      output.push(line);
      continue;
    }
    if (inFence || !/^\s*\[/.test(line)) {
      output.push(line);
      continue;
    }

    const sameLine = bracketedMath(line);
    if (sameLine) {
      output.push(`$$\n${sameLine}\n$$`);
      continue;
    }

    const firstLine = line.replace(/^\s*\[\s?/, '');
    const blockLines = [firstLine];
    let close = index + 1;
    while (close < lines.length && close <= index + 12 && lines[close].trim() && !/\]\s*$/.test(lines[close])) {
      blockLines.push(lines[close]);
      close++;
    }
    const closeLine = lines[close]?.trim();
    if (closeLine && /\]\s*$/.test(closeLine)) {
      blockLines.push(closeLine === ']' ? '' : closeLine.slice(0, -1));
      const formula = blockLines.join('\n').trim();
      if (bracketedMath(`[${formula}]`)) {
        output.push(...lines.slice(index, close + 1));
        index = close;
        continue;
      }
    }
    output.push(line);
  }

  return output.join('\n');
}
