import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildPresentation } from '../lib/analytics-response.ts';

const require = createRequire(import.meta.url);
function component(file: string): any {
  const exported = {};
  const source = ts.transpileModule(readFileSync(new URL(`../components/admin/${file}.tsx`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(source, { exports: exported, require: (name: string) => name === './AnalyticsMarkdown' ? component('AnalyticsMarkdown') : require(name) });
  return exported;
}
const { AnalyticsAnswer } = component('AnalyticsAnswer');
const { AnalyticsMarkdown } = component('AnalyticsMarkdown');
const evidence = { sessions: 3, uniqueReaders: 2, readingMinutes: 60, unavailable: [], mostUsed: [{ id: 1, title: '<script>alert(1)</script>', author: 'Creator', volume: 1, cover: 'javascript:alert(1)', format: 'Manga', sessions: 3, copies: 2 }], leastUsed: [] };

test('actual table and chart components render verified values with escaped text', () => {
  for (const layout of ['table', 'chart']) {
    const value = buildPresentation({ bookMode: 'most', layout }, evidence);
    const html = renderToStaticMarkup(React.createElement(AnalyticsAnswer, { value }));
    assert.ok(!html.includes('<script>'));
    assert.ok(html.includes('&lt;script&gt;'));
    assert.ok(!html.includes('javascript:'));
    assert.match(html, layout === 'table' ? /<table/ : /aria-label="Verified analytics chart"/);
  }
});

test('cards reject unsafe cover URL and Markdown cannot inject HTML', () => {
  const value = buildPresentation({ bookMode: 'most' }, evidence);
  const cards = renderToStaticMarkup(React.createElement(AnalyticsAnswer, { value }));
  assert.ok(!cards.includes('javascript:'));
  assert.match(cards, /No cover/);
  const markdown = renderToStaticMarkup(React.createElement(AnalyticsMarkdown, { text: '## Heading\n**Bold**\n1. First\n<script>alert(1)</script>' }));
  assert.match(markdown, /<h3/);
  assert.match(markdown, /<strong>Bold<\/strong>/);
  assert.match(markdown, /<ol/);
  assert.ok(!markdown.includes('<script>'));
});
