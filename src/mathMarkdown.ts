const LATEX_MARKER = /\\(?:frac|sum|int|cdots|sqrt|lim|prod|partial|text|left|right|begin|end)\b|(?:\^|_)\{[^{}]+\}/;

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

    const sameLine = line.match(/^\s*\[\s*(.*?)\s*\]\s*$/);
    if (sameLine && LATEX_MARKER.test(sameLine[1])) {
      output.push(`$$\n${sameLine[1].trim()}\n$$`);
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
      if (LATEX_MARKER.test(formula)) {
        output.push(`$$\n${formula}\n$$`);
        index = close;
        continue;
      }
    }
    output.push(line);
  }

  return output.join('\n');
}
