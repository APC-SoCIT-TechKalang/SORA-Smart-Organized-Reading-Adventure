// Opt-in live check. Run with BON_LIVE_TEST=1 and server environment variables set.
import handler from '../api/bon-chat.ts';
import { readFileSync } from 'node:fs';

try {
  for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z_0-9]*)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch { /* Environment may be supplied by the shell. */ }

if (process.env.BON_LIVE_TEST !== '1') {
  console.error('Set BON_LIVE_TEST=1 to allow live Supabase and OpenRouter requests.');
  process.exit(1);
}
for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'OPENROUTER_API_KEY']) {
  if (!process.env[name]) { console.error(`${name} is required`); process.exit(1); }
}

const prompts = [
  'Recommend a gentle manga about ordinary daily life, with no battles or violence.',
  'I want a light novel with political intrigue and careful world-building. No manga.',
  'May manga ba tungkol sa rivalry at sports, pero ayoko ng supernatural powers?',
  'I want a relaxing story with a shy main character and no spoilers.',
  'Actually, shy is optional. A genuinely calm story matters most. No fighting.',
  'Recommend something like Blue Lock for its intense competition. Exclude Blue Lock itself.',
  'Which first volume of an available fantasy series should a new reader start with?',
  'Gusto ko ng emotional manga about friendship, pero hindi horror. No spoilers please.',
  'Recommend a manga with an intelligent but lazy protagonist.',
  'I want a manga with a strong female protagonist, not just a female side character.',
];
let history = [];
const selected = process.env.BON_LIVE_FOCUS ? prompts.filter((_, index) => process.env.BON_LIVE_FOCUS.split(',').includes(String(index + 1))) : prompts;
for (const prompt of selected) {
  if (!prompt.startsWith('Actually,')) history = [];
  const started = performance.now();
  let status = 200;
  let payload;
  const response = { status(code) { status = code; return this; }, setHeader() {}, json(value) { payload = value; } };
  await handler({ method: 'POST', headers: { 'x-forwarded-for': 'bon-live-check' }, body: { message: prompt, history, context: { section: 'catalog' } } }, response);
  const recommendations = Array.isArray(payload?.recommendations) ? payload.recommendations.map((item) => ({ id: item.id, reason: item.reason })) : [];
  console.log(JSON.stringify({ prompt, status, latencyMs: Math.round(performance.now() - started), message: payload?.message, recommendations, error: status === 200 ? undefined : payload?.error }));
  if (status !== 200) process.exitCode = 1;
  history = [...history, { role: 'user', content: prompt }, { role: 'assistant', content: String(payload?.message ?? '') }].slice(-6);
}
