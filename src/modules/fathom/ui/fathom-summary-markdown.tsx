import type { ReactNode } from "react";

const SAFE_LINK = /^https:\/\/(?:[a-z0-9-]+\.)*fathom\.video\//i;

/** Converte `**negrito**` e `[texto](url)` em elementos React, sem HTML bruto. */
function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    const key = `${keyPrefix}-${index++}`;
    if (match[1] !== undefined) {
      const label = inline(match[1], key);
      nodes.push(SAFE_LINK.test(match[2] ?? "")
        ? <a className="underline decoration-dotted underline-offset-2 hover:text-primary" href={match[2]} key={key} rel="noreferrer" target="_blank">{label}</a>
        : <span key={key}>{label}</span>);
    } else {
      nodes.push(<strong key={key}>{match[3]}</strong>);
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

/** Renderizador mínimo do resumo em Markdown gerado pelo Fathom (títulos, listas, links, negrito). */
export function FathomSummaryMarkdown({ markdown }: Readonly<{ markdown: string }>) {
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = () => {
    if (list.length > 0) blocks.push(<ul className="ml-4 list-disc space-y-1" key={`list-${blocks.length}`}>{list}</ul>);
    list = [];
  };
  markdown.split(/\r?\n/).forEach((raw, lineIndex) => {
    const line = raw.trim();
    if (!line) {
      flush();
      return;
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push(<h4 className="mt-3 text-sm font-semibold first:mt-0" key={`h-${lineIndex}`}>{inline(heading[1]!, `h-${lineIndex}`)}</h4>);
      return;
    }
    const item = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
    if (item) {
      list.push(<li key={`li-${lineIndex}`}>{inline(item[1]!, `li-${lineIndex}`)}</li>);
      return;
    }
    flush();
    blocks.push(<p key={`p-${lineIndex}`}>{inline(line, `p-${lineIndex}`)}</p>);
  });
  flush();
  return <div className="space-y-2 text-sm leading-relaxed">{blocks}</div>;
}
