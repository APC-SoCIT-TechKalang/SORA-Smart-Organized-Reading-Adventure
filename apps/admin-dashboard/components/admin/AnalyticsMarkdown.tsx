import { Fragment } from "react";

// Deliberately supports text formatting only. HTML, links and images remain text;
// React escapes every leaf, so model output cannot inject markup or URLs.
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|_[^_\n]+_)/g).map((part, index) =>
    part.startsWith("**") ? <strong key={index}>{part.slice(2, -2)}</strong> :
    /^[*_]/.test(part) ? <em key={index}>{part.slice(1, -1)}</em> : <Fragment key={index}>{part}</Fragment>);
}

export function AnalyticsMarkdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) { blocks.push(<h3 key={i} className="font-bold">{inline(heading[1])}</h3>); i++; continue; }
    const list = line.match(/^\s*(?:([-*])|\d+\.)\s+(.+)$/);
    if (list) {
      const ordered = !list[1], items = [], key = i;
      while (i < lines.length) {
        const item = lines[i].match(ordered ? /^\s*\d+\.\s+(.+)$/ : /^\s*[-*]\s+(.+)$/);
        if (!item) break;
        items.push(<li key={i++}>{inline(item[1])}</li>);
      }
      blocks.push(ordered ? <ol key={key} className="list-decimal space-y-1 pl-5">{items}</ol> : <ul key={key} className="list-disc space-y-1 pl-5">{items}</ul>);
      continue;
    }
    blocks.push(<p key={i++}>{inline(line)}</p>);
  }
  return <div className="space-y-2.5 break-words [overflow-wrap:anywhere]">{blocks}</div>;
}
