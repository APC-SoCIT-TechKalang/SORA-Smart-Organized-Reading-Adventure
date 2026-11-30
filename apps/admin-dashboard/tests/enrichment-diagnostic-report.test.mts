import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnosticPanelEnabled, sanitizeEnrichmentReport } from '../lib/enrichment-diagnostic-report.ts';

test('diagnostic panel is enabled only for Preview or explicit local development', () => {
  assert.equal(diagnosticPanelEnabled({ VERCEL_ENV: 'preview', NODE_ENV: 'production' }), true);
  assert.equal(diagnosticPanelEnabled({ VERCEL_ENV: 'production', CATALOG_DIAGNOSTICS: '1' }), false);
  assert.equal(diagnosticPanelEnabled({ NODE_ENV: 'production', CATALOG_DIAGNOSTICS: '1' }), false);
  assert.equal(diagnosticPanelEnabled({ NODE_ENV: 'development' }), false);
});

test('diagnostic export strips nested secrets and preserves safe usage through repeated sanitization', () => {
  const report = sanitizeEnrichmentReport({
    status: 'completed', invoked: true, provider: 'OpenRouter', model: 'openai/gpt-6-luna', isbn: '9781642751376',
    authorization: 'Bearer PRIVATE', apiKey: 'PRIVATE', email: 'private@example.test',
    requestedFields: ['genres', 'Bearer PRIVATE'], appliedFields: ['genres'],
    rejectionReasons: { quote_mismatch: 2, PRIVATE: 'secret' },
    usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.001, apiKey: 'PRIVATE' },
    appliedEvidence: [{ excerpt: 'PRIVATE', url: 'https://example.test?token=PRIVATE' }],
  });
  assert.ok(report);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE|private@example|Bearer|token=/);
  assert.deepEqual(sanitizeEnrichmentReport(report), report);
  assert.equal(report.inputTokens, 100);
  assert.equal(report.costUsd, 0.001);
  assert.deepEqual(report.rejectionReasons, { quote_mismatch: 2 });
});
