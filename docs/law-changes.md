# Law changes: from notice to code

How a change in the law reaches the rule packs, the estimate engine and their tests.
Whoever spots a change (the law watch, a maintainer, a contributor or a coding
assistant) opens a notice; whoever codes the fix follows the steps below.

## 1. The notice

A GitHub issue with the label **`law-change`**, one per change, titled
`<country>: <what changes> (<norm>)`, for example
`ES: hard-to-justify expenses 10 %, max 3,000 € from 2026 (RDL 43/2026)`.
The body always has these fields:

```
Country: ES
Norm: Real Decreto-ley 43/2026, art. 2.Dos
Official source: https://www.boe.es/...
In force from: 2026-01-01 (tax year 2026)
What changes: hard-to-justify expenses from 5 % / 2,000 € to 10 % / 3,000 €
Files: rule-packs/es.json (estimate.profitReliefBps, profitReliefMax, sources, version, reviewed)
Expected values: profitReliefBps 1000, profitReliefMax 3000
Tests to update: sdk/src/test/sdk.test.ts (pinned Spanish estimate)
Notes: anything that is unclear or that the coder should not change
```

The weekly law watch keeps its own summary issue (label `law-watch`); anything in it
that needs code becomes a `law-change` notice.

## 2. Coding the fix

1. Read the official source in the notice; if it disagrees with the notice, say so in the
   issue and stop.
2. Change the values in the files listed, keep the older wording when it still applies to
   past tax years (a dated entry, not an overwrite), add the norm to `sources` with the
   date you checked it, bump the pack's `version` and `reviewed` date.
3. Update or add the tests with the expected values; run `npm test` in `sdk/` and the
   rule-pack checks (`node sdk/scripts/check-estimates.mjs`).
4. Commit with a message naming the norm, push, and close the issue with the commit link.

## 3. Checking

The person or agent who opened the notice checks the closed issue against the official
source and the CI result. If something does not match, they reopen it and say what.
