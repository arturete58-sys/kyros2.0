// The AI layer prototype: a scripted model stands in for a real one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aiReply, isGrounded, numbersIn, type LlmClient } from '../agents/ai.js';
import { loadRulePack } from '../rulepacks.js';
import type { AssistantContext } from '../agents/assistant.js';

const ctx: AssistantContext = { lang: 'es', countryName: 'España', pack: loadRulePack('es'), presetId: 'general', now: new Date('2026-12-03T10:00:00Z') };

/** A model that asks for the reserve check, then answers with what it got (or with an invented figure). */
function scripted(final: (toolOutput: string) => string): LlmClient {
  return async ({ messages }) => {
    const last = messages[messages.length - 1];
    if (typeof last.content === 'string') return { toolCalls: [{ id: 't1', name: 'check_reserve', input: { revenue: 40000 } }] };
    const out = last.content.find((b) => b.type === 'tool_result');
    return { text: final(out && out.type === 'tool_result' ? out.content : '') };
  };
}

test('numbers are read in English and Spanish style', () => {
  assert.deepEqual(numbersIn('Debes 6.052,95 € y 1,234.50 USD, un 20 %, 40000'), [6052.95, 1234.5, 20, 40000]);
  assert.ok(isGrounded('El 20 de abril pagas 1.234,50 €', ['{"owed":1234.5}']));
  assert.ok(!isGrounded('Pagarás 9.999 €', ['{"owed":1234.5}']));
});

test('a grounded answer from the tools is kept', async () => {
  const llm = scripted((out) => {
    const owed = JSON.parse(out).owed as number;
    return `Con 40.000 € al año, Kyros estima ${owed.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € de impuestos y cotizaciones.`;
  });
  const r = await aiReply('¿Me llega la reserva si facturo 40.000 €?', ctx, llm, { consent: true });
  assert.equal(r.fallback, false);
  assert.ok(r.grounded);
  assert.deepEqual(r.tools, ['check_reserve']);
  assert.deepEqual(r.actions, []);
});

test('an invented figure is discarded: the rule-based assistant answers', async () => {
  const r = await aiReply('¿Me llega la reserva si facturo 40.000 €?', ctx, scripted(() => 'Pagarás exactamente 3.333,33 € este año.'), { consent: true });
  assert.equal(r.fallback, true);
  assert.ok(!r.text.includes('3.333,33'));
});

test('no consent, no model call; a failing model falls back', async () => {
  let called = false;
  const spy: LlmClient = async () => {
    called = true;
    return { text: 'hola' };
  };
  await assert.rejects(aiReply('hola', ctx, spy, { consent: false }));
  assert.equal(called, false);
  const broken: LlmClient = async () => {
    throw new Error('HTTP 529');
  };
  const r = await aiReply('¿Cuándo pago el IVA?', ctx, broken, { consent: true });
  assert.equal(r.fallback, true);
  assert.ok(r.text.length > 0);
});

test('the chat-completions adapter sends the tools and reads tool calls back', async () => {
  const { chatCompletionsClient } = await import('../agents/ai.js');
  let sent: { tools: unknown[]; messages: { role: string }[] } | undefined;
  const fake = (async (_url: string, init: { body: string }) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ choices: [{ message: { content: null, tool_calls: [{ id: 'c1', function: { name: 'upcoming_deadlines', arguments: '{"days":90}' } }] } }] }));
  }) as unknown as typeof fetch;
  const llm = chatCompletionsClient({ url: 'http://localhost:11434/v1', model: 'local', fetchImpl: fake });
  const turn = await llm({ system: 's', messages: [{ role: 'user', content: 'q' }], tools: (await import('../agents/ai.js')).AI_TOOLS });
  assert.equal(sent!.tools.length, 4);
  assert.equal(sent!.messages[0].role, 'system');
  assert.deepEqual(turn.toolCalls, [{ id: 'c1', name: 'upcoming_deadlines', input: { days: 90 } }]);
});
