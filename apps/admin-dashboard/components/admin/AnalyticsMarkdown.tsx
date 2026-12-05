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
    if (line.includes("|") && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(lines[i + 1] ?? "")) {
      const cells = (row: string) => row.trim().replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
      const headers = cells(line);
      const key = i;
      const rows: string[][] = [];
      i += 2;
      while (lines[i]?.includes("|")) {
        const row = cells(lines[i]);
        if (row.length !== headers.length) break;
        rows.push(row);
        i++;
      }
      blocks.push(
        <div key={key} className="max-w-full overflow-x-auto rounded-lg border border-[#eadfd3]" tabIndex={0} role="region" aria-label="Analytics table">
          <table className="w-full border-collapse text-left text-sm">
            <thead className="bg-[#f4e8d5]"><tr>{headers.map((cell, column) => <th key={column} scope="col" className="px-2 py-2 align-top">{inline(cell)}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-[#eadfd3]">{row.map((cell, column) => <td key={column} className="px-2 py-2 align-top">{inline(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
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
