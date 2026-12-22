// Models use square brackets for display math even when they omit the usual
// dollar delimiters. Recognize any TeX command or common math operator so
// simple expressions such as [x^2] and [f(x)\\approx 1] are covered too.
const LATEX_MARKER = /\\[a-zA-Z]+|[=^_+<>≤≥]/;

export function bracketedMath(markdown: string): string | undefined {
  const match = markdown.match(/^\s*\[\s*([\s\S]*?)\s*\]\s*$/);
  const formula = match?.[1].trim();
  return formula && LATEX_MARKER.test(formula) ? formula : undefined;
}

function isInlineMath(value: string): boolean {
  const text = value.trim();
  return Boolean(text && (LATEX_MARKER.test(text)
    || /^[A-Za-z](?:[A-Za-z0-9]*)(?:\([^()\n]*\))?$/.test(text)
    || /^[A-Za-z]!$/.test(text)));
}

function normalizeParenthesizedMath(text: string): string {
  let output = '';
  for (let index = 0; index < text.length;) {
    if (text[index] !== '(' || (index > 0 && (text[index - 1] === '$' || text[index - 1] === ']'))) {
      output += text[index++];
      continue;
    }
    let depth = 1;
    let end = index + 1;
    for (; end < text.length && depth; end++) {
      if (text[end] === '(') depth++;
      else if (text[end] === ')') depth--;
    }
    if (depth) {
      output += text[index++];
      continue;
    }
    const content = text.slice(index + 1, end - 1);
    const whole = text.slice(index, end);
    output += isInlineMath(content) ? `$${whole}$` : whole;
    index = end;
  }
  return output;
}

function normalizeInlineMath(text: string): string {
  return text.split(/(`[^`]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$)/g).map((part) => {
    if (part.startsWith('`') || part.startsWith('$$')) return part;
    if (part.startsWith('$')) {
      // Some model output mixes dollar delimiters with escaped punctuation or
      // escaped grouping parentheses inside the same math span. Those escapes
      // are invalid in KaTeX and were intended as ordinary punctuation.
      return part.replace(/\\([、，。；：()])/g, '$1');
    }
    const delimited = part.replace(/\\\(([\s\S]*?)\\\)/g, (_, formula: string) => `$${formula}$`);
    return normalizeParenthesizedMath(delimited);
  }).join('');
}

/** Convert standalone square-bracketed LaTeX blocks emitted by some models. */
export function normalizeMathMarkdown(markdown: string): string {
  const lines = markdown.split('\n');
  const output: string[] = [];
  let inFence = false;
  let inMathBlock = false;

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      output.push(line);
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      inMathBlock = !inMathBlock;
      output.push(line);
      continue;
    }
    if (inFence || inMathBlock || !/^\s*\[/.test(line)) {
      output.push(inFence || inMathBlock ? line : normalizeInlineMath(line));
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
        output.push(`$$\n${formula}\n$$`);
        index = close;
        continue;
      }
    }
    output.push(line);
  }

  return output.join('\n');
}
