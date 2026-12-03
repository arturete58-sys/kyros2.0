/**
 * The AI layer (prototype): a language model that talks to the user and calls
 * Kyros's agents as tools. The agents stay the source of every figure; the
 * model only chooses which agent to ask and puts the answer in words.
 *
 * Three rules keep it safe:
 *  1. Opt-in: nothing is sent to a model unless the caller passes `consent: true`
 *     (the app asks the user first and says which provider receives the question).
 *  2. Grounded: every number in the model's answer must come from a tool result
 *     (or the user's own question). If one does not, the answer is discarded and
 *     the rule-based assistant answers instead.
 *  3. It never signs: actions (pay, register an invoice, move country...) come only
 *     from the rule-based assistant's own reply and are confirmed in the user's wallet.
 *
 * The model is any client that follows `LlmClient`; `chatCompletionsClient` talks to
 * any OpenAI-compatible endpoint, including a free model on the user's own machine.
 */
import { checkReserve } from '../estimate.js';
import { upcomingDeadlines, type RulePack } from '../rulepacks.js';
import { accountantSummary } from '../tax-exports.js';
import { formatAmount } from '../split.js';
import { assistantReply, type AssistantAction, type AssistantContext, type AssistantReply } from './assistant.js';

export interface ToolSpec {
  name: string;
  description: string;
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
}

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string | LlmBlock[];
}
export type LlmBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; tool_use_id: string; content: string };

export interface LlmTurn {
  text?: string;
  toolCalls?: { id: string; name: string; input: Record<string, unknown> }[];
}

/** A language model: given the conversation and the tools, its next turn. */
export type LlmClient = (req: { system: string; messages: LlmMessage[]; tools: ToolSpec[] }) => Promise<LlmTurn>;

export const AI_TOOLS: ToolSpec[] = [
  {
    name: 'ask_rules',
    description: "Ask Kyros's rule-based assistant, which answers from the user's country rule pack and vault (deadlines, what is set aside, VAT rates, withholding, notices, moving country, custody, exports). Pass the user's question or a precise sub-question.",
    input_schema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] },
  },
  {
    name: 'check_reserve',
    description: 'Estimate the yearly income tax and social contributions for a revenue (VAT excluded, in the pack currency) and say whether the reserve the user chose is enough.',
    input_schema: { type: 'object', properties: { revenue: { type: 'number' }, expenses: { type: 'number' } }, required: ['revenue'] },
  },
  {
    name: 'upcoming_deadlines',
    description: 'The next tax deadlines of the user (VAT, income tax, prepayments), with dates.',
    input_schema: { type: 'object', properties: { days: { type: 'number' } } },
  },
  {
    name: 'accountant_summary',
    description: "Each fiscal period's taxable base, VAT collected, income-tax reserve and tax paid from the vault, as the accountant needs it.",
    input_schema: { type: 'object', properties: {} },
  },
];

const SYSTEM = (ctx: AssistantContext) =>
  [
    `You are the Kyros assistant. Kyros sets taxes aside when a freelancer or small business in ${ctx.countryName} is paid in stablecoins; it does not file or pay taxes and is not a tax adviser.`,
    `Answer in the user's language (${ctx.lang}), briefly and plainly.`,
    'Every figure, rate and date you give must come from a tool result in this conversation. Never compute or recall tax figures yourself; call a tool. If no tool has the answer, say so and suggest asking an accountant.',
    'You cannot move money or sign anything. When the user wants to act, tell them the app will show the action to confirm in their wallet.',
  ].join('\n');

export interface AiOptions {
  /** The user agreed to send this question (and the figures the tools return) to the model's provider. */
  consent: boolean;
  /** Tool rounds before giving up. Default 4. */
  maxRounds?: number;
}

export interface AiReply {
  text: string;
  /** Only from the rule-based assistant: the model cannot add actions. */
  actions: AssistantAction[];
  /** True when every number in the model's text was found in a tool result. */
  grounded: boolean;
  /** The model's answer was replaced by the rule-based assistant's (not grounded, or the model failed). */
  fallback: boolean;
  tools: string[];
}

function json(x: unknown): string {
  return JSON.stringify(x, (_k, v) => (typeof v === 'bigint' ? formatAmount(v) : v));
}

async function runTool(name: string, input: Record<string, unknown>, ctx: AssistantContext, rules: AssistantReply[]): Promise<unknown> {
  const pack = ctx.pack as RulePack | null | undefined;
  if (name === 'ask_rules') {
    const r = await assistantReply(String(input.question ?? ''), ctx);
    rules.push(r);
    return { intent: r.intent, text: r.text, actions: r.actions.map((a) => ('label' in a ? a.label : a.kind)) };
  }
  if (!pack || !ctx.presetId) return { error: 'No country rules are set for this vault yet.' };
  if (name === 'check_reserve') {
    const c = checkReserve(pack, ctx.presetId, { revenue: Number(input.revenue), expenses: input.expenses === undefined ? undefined : Number(input.expenses), region: ctx.region, activity: ctx.activity });
    return {
      currency: pack.currency,
      status: c.status,
      precision: c.precision,
      owed: c.owed === undefined ? undefined : Math.round(c.owed * 100) / 100,
      reserved: Math.round(c.reserved * 100) / 100,
      reservePercent: c.reserveBps / 100,
      recommendedPercent: c.recommendedBps === undefined ? undefined : c.recommendedBps / 100,
      lines: c.lines?.map((l) => ({ what: l.label ?? l.name, amount: Math.round(l.amount * 100) / 100 })),
    };
  }
  if (name === 'upcoming_deadlines') {
    const days = Math.min(400, Math.max(1, Number(input.days ?? 120)));
    return upcomingDeadlines(pack, ctx.presetId, ctx.now ?? new Date(), days).slice(0, 12).map((d) => ({ date: d.date, what: d.what, kind: d.kind }));
  }
  if (name === 'accountant_summary') {
    const sums = accountantSummary(ctx.events ?? [], String(pack.calendar.period), (t) => ((ctx.euroTokens ?? []).includes(t) ? 'EURC' : 'USDC'));
    return sums.slice(0, 8);
  }
  return { error: `unknown tool ${name}` };
}

/** Numbers written in a text, read in either 1,234.56 or 1.234,56 style. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d(?:[\d.,\u00a0\u202f]*\d)?/g)) {
    let s = m[0].replace(/[\u00a0\u202f]/g, '');
    const dots = (s.match(/\./g) ?? []).length;
    const commas = (s.match(/,/g) ?? []).length;
    if (dots && commas) {
      const dec = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
      s = s.split(dec === '.' ? ',' : '.').join('').replace(',', '.');
    } else if (dots + commas === 1) {
      const sep = dots ? '.' : ',';
      const after = s.length - s.indexOf(sep) - 1;
      s = after === 3 ? s.replace(sep, '') : s.replace(sep, '.');
    } else s = s.replace(/[.,]/g, '');
    const n = Number(s);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

/** Whether every number in `text` is a day, a year, or appears in `sources`. */
export function isGrounded(text: string, sources: string[]): boolean {
  const known = sources.flatMap(numbersIn);
  return numbersIn(text).every((n) => (Number.isInteger(n) && n <= 31) || (n >= 2000 && n <= 2100 && Number.isInteger(n)) || known.some((k) => Math.abs(k - n) < 0.01 || Math.round(k) === n));
}

/**
 * One answer from the AI layer. Falls back to the rule-based assistant when the
 * model's answer has a number no tool gave, or when the model fails.
 */
export async function aiReply(question: string, ctx: AssistantContext, llm: LlmClient, opts: AiOptions): Promise<AiReply> {
  if (!opts.consent) throw new Error('The AI assistant needs the user’s consent before a question is sent to a model.');
  const rules: AssistantReply[] = [];
  const results: string[] = [question];
  const used: string[] = [];
  const messages: LlmMessage[] = [{ role: 'user', content: question }];
  const fallback = async (): Promise<AiReply> => {
    const r = rules[0] ?? (await assistantReply(question, ctx));
    return { text: r.text, actions: r.actions, grounded: true, fallback: true, tools: used };
  };
  try {
    for (let round = 0; round < (opts.maxRounds ?? 4); round++) {
      const turn = await llm({ system: SYSTEM(ctx), messages, tools: AI_TOOLS });
      if (!turn.toolCalls?.length) {
        const text = (turn.text ?? '').trim();
        if (!text || !isGrounded(text, results)) return fallback();
        return { text, actions: rules.flatMap((r) => r.actions), grounded: true, fallback: false, tools: used };
      }
      messages.push({ role: 'assistant', content: [...(turn.text ? [{ type: 'text' as const, text: turn.text }] : []), ...turn.toolCalls.map((c) => ({ type: 'tool_use' as const, ...c }))] });
      const blocks: LlmBlock[] = [];
      for (const c of turn.toolCalls) {
        used.push(c.name);
        const out = json(await runTool(c.name, c.input ?? {}, ctx, rules));
        results.push(out);
        blocks.push({ type: 'tool_result', tool_use_id: c.id, content: out });
      }
      messages.push({ role: 'user', content: blocks });
    }
  } catch {
    return fallback();
  }
  return fallback();
}

/**
 * An `LlmClient` for any OpenAI-compatible chat-completions endpoint with tool
 * calling: a hosted provider with the operator's own key, or a model running on
 * the user's machine (Ollama, LM Studio, llama.cpp server), which costs nothing
 * and sends nothing out. Kyros keeps no key.
 */
export function chatCompletionsClient(o: { url: string; model: string; apiKey?: string; maxTokens?: number; fetchImpl?: typeof fetch }): LlmClient {
  return async ({ system, messages, tools }) => {
    const msgs: Record<string, unknown>[] = [{ role: 'system', content: system }];
    for (const m of messages) {
      if (typeof m.content === 'string') {
        msgs.push({ role: m.role, content: m.content });
        continue;
      }
      if (m.role === 'assistant') {
        const text = m.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n');
        const calls = m.content.filter((b): b is Extract<LlmBlock, { type: 'tool_use' }> => b.type === 'tool_use');
        msgs.push({ role: 'assistant', content: text || null, tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.input) } })) });
      } else {
        for (const b of m.content) if (b.type === 'tool_result') msgs.push({ role: 'tool', tool_call_id: b.tool_use_id, content: b.content });
      }
    }
    const res = await (o.fetchImpl ?? fetch)(`${o.url.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(o.apiKey ? { authorization: `Bearer ${o.apiKey}` } : {}) },
      body: JSON.stringify({
        model: o.model,
        max_tokens: o.maxTokens ?? 800,
        messages: msgs,
        tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })),
      }),
    });
    if (!res.ok) throw new Error(`model API: HTTP ${res.status}`);
    const body = (await res.json()) as { choices: { message: { content?: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[] };
    const msg = body.choices[0]?.message ?? {};
    return {
      text: msg.content ?? undefined,
      toolCalls: msg.tool_calls?.map((c) => ({ id: c.id, name: c.function.name, input: JSON.parse(c.function.arguments || '{}') as Record<string, unknown> })),
    };
  };
}
