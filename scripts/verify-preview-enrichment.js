// Run in DevTools Console on the signed-in Admin Preview. This performs only
// ISBN lookups. It downloads catalog results and never prints or exports tokens.
// First assign window.SORA_TEST_ISBNS = ['...', '...']; using real printed ISBNs.
(async () => {
  const isbns = [...new Set(window.SORA_TEST_ISBNS ?? [])];
  if (!isbns.length || isbns.length > 50) throw Error('Set SORA_TEST_ISBNS to 1–50 ISBN strings first.');
  const sessions = Object.keys(localStorage).filter(key => /^sb-.*-auth-token$/.test(key)).flatMap(key => {
    try { const item = JSON.parse(localStorage.getItem(key)); return item?.access_token ? [item] : []; }
    catch { return []; }
  });
  if (sessions.length !== 1) throw Error('Open a signed-in Admin Preview tab with one active Supabase session.');
  const token = sessions[0].access_token;
  const records = [];
  for (const isbn of isbns) {
    const record = { isbn };
    for (const [phase, options] of Object.entries({ before: { useAi: false }, after: { useAi: true, forceAi: true } })) {
      const start = performance.now();
      const response = await fetch('/api/catalog/lookup', {
        method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ isbn, seriesBatch: true, ...options }),
      });
      if (response.status === 401 || response.status === 403) throw Error('Staff session or role check failed. Sign in again.');
      if (response.status === 429) throw Error('Provider limit reached. Wait and retry a smaller batch.');
      record[phase] = { status: response.status, latencyMs: Math.round(performance.now() - start), ...(await response.json()) };
    }
    records.push(record);
    console.info('Completed ISBN comparison', isbn, record.after.enrichment?.status);
  }
  const fields = [...new Set(records.flatMap(row => Object.keys(row.after.metadata ?? {})))];
  const summary = Object.fromEntries(fields.map(field => [field, Object.fromEntries(['before', 'after'].map(phase => [phase, {
    filled: records.filter(row => row[phase].metadata?.[field]).length,
    aiApplied: records.filter(row => row[phase].enrichment?.appliedFields?.includes(field)).length,
    aiReview: records.filter(row => row[phase].enrichment?.reviewFields?.includes(field)).length,
    empty: records.filter(row => !row[phase].metadata?.[field]).length,
  }]))]));
  const output = { testedAt: new Date().toISOString(), host: location.hostname, summary, records };
  const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = 'sora-preview-enrichment-results.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  console.table(summary);
})();
