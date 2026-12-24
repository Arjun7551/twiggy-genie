import { parseSafeMarkdown, type InlineNode, type MarkdownBlock } from "@/lib/ai/markdown";

function InlineContent({ nodes }: { nodes: InlineNode[] }) {
  return nodes.map((node, index) => {
    const key = `${node.type}-${index}`;
    if (node.type === "strong") return <strong key={key} className="font-bold">{node.value}</strong>;
    if (node.type === "emphasis") return <em key={key}>{node.value}</em>;
    if (node.type === "code") return <code key={key} className="rounded bg-forest/10 px-1 py-0.5 font-mono text-[0.92em]">{node.value}</code>;
    if (node.type === "link" && node.href) {
      return <a key={key} href={node.href} target="_blank" rel="noreferrer noopener" className="font-semibold text-terracotta underline underline-offset-2">{node.value}</a>;
    }
    return <span key={key}>{node.value}</span>;
  });
}

function Block({ block, index }: { block: MarkdownBlock; index: number }) {
  const key = `${block.type}-${index}`;
  if (block.type === "unordered-list") {
    return <ul key={key} className="my-2 list-disc space-y-1 pl-5">{block.items.map((item, itemIndex) => <li key={itemIndex}><InlineContent nodes={item} /></li>)}</ul>;
  }
  if (block.type === "ordered-list") {
    return <ol key={key} className="my-2 list-decimal space-y-1 pl-5">{block.items.map((item, itemIndex) => <li key={itemIndex}><InlineContent nodes={item} /></li>)}</ol>;
  }
  if (block.type === "quote") {
    return <blockquote key={key} className="my-2 border-l-2 border-saffron pl-3 text-forest/75"><InlineContent nodes={block.children} /></blockquote>;
  }
  if (block.type === "heading") {
    return <h3 key={key} className="my-2 font-display text-base font-bold text-forest"><InlineContent nodes={block.children} /></h3>;
  }
  if (block.type === "paragraph") {
    return <p key={key} className="my-2 first:mt-0 last:mb-0"><InlineContent nodes={block.children} /></p>;
  }
  return null;
}

export function AssistantMarkdown({ content }: { content: string }) {
  return <div className="whitespace-pre-wrap text-sm leading-relaxed text-forest">{parseSafeMarkdown(content).map((block, index) => <Block key={`${block.type}-${index}`} block={block} index={index} />)}</div>;
}
