import type { ReactNode } from 'react';

function inline(value: string): ReactNode[] {
  return value.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={index}>{part.slice(2, -2)}</strong>
      : part,
  );
}

/** Render BON's small Markdown subset as React text, never as HTML. */
export function BonRichText({ text }: { text: string }) {
  const blocks = text.trim().split(/\n\s*\n/);
  return <div className="bon-message-content">{blocks.map((block, index) => {
    const lines = block.split('\n');
    const list = lines.every(line => /^\s*[-*]\s+/.test(line));
    return list
      ? <ul key={index}>{lines.map((line, item) => <li key={item}>{inline(line.replace(/^\s*[-*]\s+/, ''))}</li>)}</ul>
      : <p key={index}>{lines.map((line, item) => <span key={item}>{item > 0 ? <br /> : null}{inline(line)}</span>)}</p>;
  })}</div>;
}
