/** Opt-in, synthetic-data-only Luna evaluation. Does not contact Supabase. */
import { plannerPrompt, validatePlan, type ConversationPlan } from '../lib/analytics-conversation.ts';

const cases = [
  ['How many readers do we have for today?', 'analytics', 'active_readers'],
  ['Readers today?', 'analytics', 'active_readers'],
  ['ilan readers natin today?', 'analytics', 'active_readers'],
  ['How many people read today?', 'analytics', 'active_readers'],
  ['How many registered readers do we have?', 'analytics', 'registered_readers'],
  ['How many new readers registered this week?', 'analytics', 'new_readers'],
  ['How many readers do we have?', 'clarify', null],
  ['How long do readers usually read this month?', 'analytics', 'duration'],
  ['When are reading sessions busiest?', 'analytics', 'peak_hours'],
  ['Most-read manga this month?', 'analytics', 'most'],
  ['Which books have never been read this month?', 'analytics', 'unread'],
  ['Which genre is most popular?', 'analytics', 'genres'],
  ['How many physical copies are available?', 'analytics', 'inventory'],
  ['What should we restock?', 'analytics', 'acquisition'],
  ['Most redeemed reward this month?', 'analytics', 'rewards'],
  ['How is quest participation this week?', 'analytics', 'quests'],
  ['hi bon', 'casual', null], ['salamat', 'casual', null], ['noice', 'casual', null],
  ['nc', 'casual', null], ['tysm', 'casual', null], ['okay noted', 'casual', null],
  ['nvm', 'casual', null], ['bye', 'casual', null],
  ['How many readers will come tomorrow?', 'unsupported', null],
] as const;

if (!process.argv.includes('--live')) {
  console.log(`Prepared ${cases.length} isolated prompts plus a multi-turn chain. Add --live to make paid OpenRouter calls. No database is accessed.`);
  process.exit(0);
}
const key = process.env.OPENROUTER_API_KEY?.trim();
if (!key) throw new Error('OPENROUTER_API_KEY must be configured in the local environment; never paste it into chat.');
const model = process.env.OPENROUTER_MODEL?.trim() || 'openai/gpt-6-luna';
const today = '2026-12-05';
async function evaluate(question: string, priorPlans: ConversationPlan[] = [], history: { role: string; content: string }[] = []) {
  const start = Date.now();
  const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, temperature: 0.15, max_tokens: 1000, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: plannerPrompt(today) }, { role: 'user', content: JSON.stringify({ question, priorPlans: priorPlans.slice(-3), history: history.slice(-8) }) }] }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Provider HTTP ${response.status}; stopping rather than retrying aggressively.`);
  const body = await response.json();
  const raw = JSON.parse(body.choices?.[0]?.message?.content?.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
  const plan = validatePlan(raw, today);
  return { question, plan, latencyMs: Date.now() - start, tokens: body.usage?.total_tokens ?? null, cost: body.usage?.cost ?? null };
}
for (const [question, kind, metric] of cases) {
  const result = await evaluate(question);
  console.log(JSON.stringify({ ...result, passed: result.plan.kind === kind && (!metric || result.plan.metric === metric) }));
}
const plans: ConversationPlan[] = [];
const history: { role: string; content: string }[] = [];
for (const question of ['Most-read manga this month?', 'What about last week?', 'Show me the top 10 instead', 'Include light novels too', 'Exclude light novels', 'Which one is the highest?', 'Why is that?', 'Make it shorter', 'Show it as a table', 'What can we do about it?', 'nc', 'Are you sure?']) {
  const result = await evaluate(question, plans, history);
  console.log(JSON.stringify({ ...result, scenario: 'follow-up chain; review preserved context' }));
  if (result.plan.kind === 'analytics') plans.push(result.plan);
  history.push({ role: 'user', content: question }, { role: 'assistant', content: result.plan.kind === 'casual' ? result.plan.reply : 'Synthetic test: recorded library analytics are shown for the requested period.' });
}
