import type { ReferralField } from "./referral-summary";

export function referralTokenPattern(field: ReferralField) {
  return new RegExp(`(?<![\\w.])\\.${field}\\b`, "gi");
}

/** Matches any of the given dot phrases, such as ".hst" or a Quicktext shortcut. Longer names are tried first. */
export function dotPhrasePattern(tokens: readonly string[]) {
  const names = [...new Set(tokens.map(token => token.trim().replace(/^\./, "").toLowerCase()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&"));
  return names.length ? new RegExp(`(?<![\\w.])\\.(?:${names.join("|")})(?!\\w)`, "gi") : undefined;
}

/** Match visible text across inline formatting, keeping paragraphs and line breaks separate. */
export function tokenRanges(editor: HTMLElement, pattern: RegExp) {
  const ranges: Range[] = [];
  let nodes: Text[] = [];
  function finishLine() {
    if (!nodes.length) return;
    const text = nodes.map(node => node.data).join("");
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      const range = document.createRange();
      let offset = 0;
      for (const node of nodes) {
        const next = offset + node.length;
        if (start >= offset && start < next) range.setStart(node, start - offset);
        if (end > offset && end <= next) {
          range.setEnd(node, end - offset);
          break;
        }
        offset = next;
      }
      ranges.push(range);
    }
    nodes = [];
  }
  function visit(node: Node) {
    if (node instanceof Text) {
      nodes.push(node);
    } else if (node instanceof HTMLElement) {
      const boundary = node.matches("br, div, p, li, ul, ol, h1, h2, h3, h4, h5, h6, pre, blockquote, td, th, hr");
      if (boundary) finishLine();
      if (!node.hidden && !node.matches("script, style")) node.childNodes.forEach(visit);
      if (boundary) finishLine();
    }
  }
  editor.childNodes.forEach(visit);
  finishLine();
  return ranges;
}

export function fillReferralToken(editor: HTMLElement, field: ReferralField, value: string) {
  const ranges = tokenRanges(editor, referralTokenPattern(field));
  for (const range of ranges.reverse()) {
    const fragment = document.createDocumentFragment();
    value.split("\n").forEach((line, index) => {
      if (index) fragment.append(document.createElement("br"));
      fragment.append(line);
    });
    range.deleteContents();
    range.insertNode(fragment);
  }
  return ranges.length;
}
