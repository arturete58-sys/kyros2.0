# AI layer (prototype)

Kyros's agents are deterministic: they read the rule packs and the vault and return figures, dates and actions. The AI layer puts a language model in front of them, so the user can ask in their own words and get one clear answer. The agents stay the source of every number.

Code: `sdk/src/agents/ai.ts`. Tests: `sdk/src/test/ai.test.ts`.

## How it works

1. The model receives the user's question and four tools:
   - `ask_rules`: the rule-based assistant (deadlines, what is set aside, VAT rates, withholding, notices, moving country, custody, exports);
   - `check_reserve`: the yearly estimate for a revenue and whether the reserve is enough;
   - `upcoming_deadlines`: the next VAT, income-tax and prepayment dates;
   - `accountant_summary`: each period's base, VAT, reserve and tax paid, as the accountant needs it.
2. It calls the tools it needs (up to four rounds) and writes the answer.
3. Kyros checks the answer before showing it.

## Safety rules

- **Opt-in.** Nothing is sent to a model unless the caller passes `consent: true`. The app must ask first and name the provider that receives the question.
- **Grounded.** Every number in the model's answer must appear in a tool result or in the user's question. Days of the month and years are allowed. If any other number appears, the answer is dropped and the rule-based assistant answers instead (`fallback: true`).
- **Never signs.** The model cannot create actions. Actions (pay, register an invoice, move country) come only from the rule-based assistant's reply, and the user confirms each one in their own wallet.
- **Failure-safe.** If the model or its API fails, the rule-based assistant answers.

## Models

`chatCompletionsClient` talks to any OpenAI-compatible chat-completions endpoint with tool calling:

- a model on the user's own machine (Ollama, LM Studio, llama.cpp server): free, and nothing leaves the device;
- a hosted provider, with the operator's own key, called from a server so the key is never in the browser.

Kyros keeps no key.

## Not done yet

- A switch in the app's assistant screen (off by default), with the consent text.
- A server proxy for hosted models, with rate limits.
- An evaluation set: questions in six languages with the expected tool calls and figures.
