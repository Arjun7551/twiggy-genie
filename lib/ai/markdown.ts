export type InlineNode =
  | { type: "text"; value: string }
  | { type: "strong" | "emphasis" | "code"; value: string }
  | { type: "link"; value: string; href: string | null };

export type MarkdownBlock =
  | { type: "paragraph" | "heading" | "quote"; level?: number; children: InlineNode[] }
  | { type: "unordered-list" | "ordered-list"; items: InlineNode[][] };

function safeLinkTarget(value: string): string | null {
  try {
    const url = new URL(value);
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? value : null;
  } catch {
    return null;
  }
}

export function parseInlineMarkdown(value: string): InlineNode[] {
  const nodes: InlineNode[] = [];
  const pattern = /\*\*([^*\n]+)\*\*|__([^_\n]+)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > cursor) nodes.push({ type: "text", value: value.slice(cursor, index) });
    if (match[1] || match[2]) nodes.push({ type: "strong", value: match[1] ?? match[2] });
    else if (match[3] || match[4]) nodes.push({ type: "emphasis", value: match[3] ?? match[4] });
    else if (match[5]) nodes.push({ type: "code", value: match[5] });
    else if (match[6]) nodes.push({ type: "link", value: match[6], href: safeLinkTarget(match[7]) });
    cursor = index + match[0].length;
  }
  if (cursor < value.length) nodes.push({ type: "text", value: value.slice(cursor) });
  return nodes;
}

function isBlockStart(line: string): boolean {
  return /^#{1,3}\s+/.test(line) || /^>\s?/.test(line) || /^\s*(?:[-*+]\s+|\d+[.)]\s+)/.test(line);
}

export function parseSafeMarkdown(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, children: parseInlineMarkdown(heading[2]) });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      blocks.push({ type: "quote", children: parseInlineMarkdown(line.replace(/^>\s?/, "")) });
      index += 1;
      continue;
    }

    const listMatch = line.match(/^\s*(?:([-*+])|(\d+)[.)])\s+(.+)$/);
    if (listMatch) {
      const type = listMatch[1] ? "unordered-list" : "ordered-list";
      const items: InlineNode[][] = [];
      while (index < lines.length) {
        const item = lines[index].trim().match(/^(?:[-*+]|\d+[.)])\s+(.+)$/);
        if (!item || (type === "unordered-list") !== /^[-*+]/.test(lines[index].trim())) break;
        items.push(parseInlineMarkdown(item[1]));
        index += 1;
      }
      blocks.push({ type, items });
      continue;
    }

    const paragraph = [line];
    index += 1;
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines[index].trim())) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push({ type: "paragraph", children: parseInlineMarkdown(paragraph.join(" ")) });
  }

  return blocks;
}
