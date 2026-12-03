# Rule packs

A rule pack is a JSON file per jurisdiction ([schema](../rule-packs/schema.json)). It holds the country's VAT tables with their dates, suggested vault presets, the fiscal calendar and a simplified tax estimate. The vault enforces percentages and dates; it does not compute taxes, and a new country is a new file with no contract change.

| Field | Meaning |
| --- | --- |
| `vatRates[]` | The country's VAT, GST or sales-tax rates, each table with the date it applies from (`proposed: true` for announced changes that are not law yet) |
| `presets[].vatRate` | Which rate of the table a preset charges; the rule follows the table's dates |
| `presets[].buckets[]` | Suggested reserves as a share of the taxable base (`name`, `bps`) |
| `presets[].covers` | What the reserve is meant to cover: `incomeTax`, `social` or both |
| `estimate` | Simplified annual estimate (income-tax brackets, social contributions) used by the reserve check |
| `calendar` | The official deadlines: the booking period (the VAT filing period), when each period's VAT is due, when the income-tax reserve is due (the annual payment, after the fiscal year), buckets with their own date, the prepayments along the year with how their amount is worked out (`amount`: Spain's modelo 130, a share of last year's tax, a share of the year's estimate, the reserve so far, or the tax office's notice), and what happens on weekends and holidays (`workdays`: next working day, the day before, or no move; with sources). Each tax's leftover reserve can be released only after its own date. The holidays themselves are generated into `rule-packs/holidays/` |
| `regions[]` | Parts of a country with their own income tax (the 50 US states and DC), added when the user picks one |
| `prepayment` | How the law sets income-tax prepayments objectively: a share of last year's tax, or of each period's profit |
| `reviewed` | Date the rates were last checked against the sources |
| `sources[]` | Where each figure comes from; `official: true` for tax authorities, legislators and other public bodies, `checked` for the date it was last compared |

## First: where does the user pay?

Income tax is due where the user is **tax resident**, not where the client is or where the stablecoins arrive. Every pack has a `residence` section: the day test (183 days in most countries), the other tests (home, family, centre of interests, intention to reside), what residents are taxed on (worldwide, territorial, remittance, or no income tax) and the regimes for newcomers and nomads.

```ts
residenceGuide(packs, { days: { ID: 250, ES: 60 }, citizenships: ['ES'] });
// ID is likely your tax residence (250 days, over the 183-day test): use the Indonesia pack.
```

A Spanish freelancer living in Bali for most of the year is resident in Indonesia (more than 183 days in 12 months, or a stay permit of more than 183 days as intention to reside) and pays Indonesian tax on worldwide income. The E33G remote-worker visa is an immigration status, not a tax exemption. If they keep their home or family in Spain, Spain can claim them too, and the Spain–Indonesia treaty decides. US citizens are taxed by the US wherever they live. When two countries claim the user, the guide says so instead of picking one.

## The user chooses the reserve

Presets are a starting point. The user picks one of the country's VAT rates and sets the reserve they want, and `checkReserve` tells them whether it is enough for their country, regime, activity and income:

```ts
import { loadRulePack, customRule, checkReserve } from 'kyros-sdk';

const es = loadRulePack('es');
// A software freelancer in Spain expecting EUR 80,000 a year, choosing a 20% reserve.
const check = checkReserve(es, 'general', { revenue: 80_000, activity: 'software', reserveBps: 2000 });
// check.status: 'short' | 'ok' | 'generous' | 'unknown'
// check.requiredBps, check.owed, check.shortfall, check.lines (each tax and contribution)

const rule = customRule(es, { vatRate: 'standard', reserves: [{ name: 'irpf', bps: 2500 }] }); // VAT in force + the user's reserve
```

- **short**: the reserve is below the estimated tax; the app suggests the required percentage.
- **ok**: the reserve covers the estimate with less than 10 points to spare.
- **generous**: more than 10 points above; the surplus goes back to the user after the release date anyway.
- **unknown**: no estimate for that case (a US person in the Cayman Islands, who owes US tax on worldwide income); the user compares with their adviser's figure.

### Regions with their own income tax

| Country | Regions | What changes |
| --- | --- | --- |
| Spain | 15 common-regime communities, Navarra, Bizkaia, Gipuzkoa, Araba, Ceuta, Melilla | The regional half of IRPF (AEAT 2025 scales); Navarra and the Basque Country replace both halves with their foral IRPF; Ceuta and Melilla get the 60% deduction; Canarias uses IGIC presets instead of IVA |
| United States | 50 states and DC | State brackets for 2026; local taxes as an extra rate |
| Canada | 13 provinces and territories | Provincial brackets for 2026 (CRA), Ontario surtax, Quebec abatement |
| United Kingdom | Scotland | Scottish rates 2026-27 |
| Germany | Church tax by Land | 8% or 9% of income tax; the solidarity surcharge applies everywhere |

| Switzerland | 26 cantons (their capitals) | Federal, cantonal and communal income tax from the Federal Tax Administration's own calculator, regenerated every January and July by [a workflow](../.github/workflows/swiss-scales.yml) |

Liechtenstein's communal multipliers (the highest, 180%, is used), Italy's regional and municipal surcharges (a default 2.5% is used) and local business taxes (French CFE, Colombian ICA, Brazilian ISS, Puerto Rico's municipal licence) are not modelled per region yet.

## Set up from the activity

The user does not need to know their VAT category. `suggestSetup` takes what they do and who pays them and returns the VAT, the regime and the recommended reserve, with the reasons:

```ts
suggestSetup(loadRulePack('es'), { activity: 'software', client: 'consumer-local', revenue: 80_000, region: 'MD' });
// VAT 21% (standard), preset `general`, reserve 25.75% (estimate + 4-point margin for a strict country)
suggestSetup(loadRulePack('es'), { activity: 'software', client: 'business-eu' });   // reverse charge: no VAT in the vault
suggestSetup(loadRulePack('es'), { activity: 'health', client: 'consumer-local' });  // exempt
```

| Activity | VAT treatment |
| --- | --- |
| Software, consulting, design and content, web3 services, online sales of goods | Standard rate |
| Medical and health care, recognised education | Exempt in the EU (Directive 2006/112/EC, art. 132), the UK, Switzerland, Liechtenstein, Australia, Canada and Monaco; standard elsewhere, flagged to check |
| Books | The country's reduced rate (4% in Spain, 7% in Germany, 5.5% in France), zero in the UK and Ireland |
| Restaurant food | The country's reduced rate (10% in Spain, France and Italy, 7% in Germany, 9% in the Netherlands and Ireland) |

| Client | VAT |
| --- | --- |
| Consumers or businesses in the same country | As the activity |
| A business in another EU state | Reverse charge: the client accounts for VAT |
| A client in another country | Outside the scope or zero-rated for services |

### The safety margin

How much margin a reserve needs depends on how exact the figure is and how hard the country comes down on short or late payment. Each pack has an `enforcement` level, with the facts behind it:

| Precision | Strict (Spain, Germany, Italy, Portugal, Brazil, India, Argentina) | Standard | Lenient |
| --- | --- | --- | --- |
| exact | 0 | 0 | 0 |
| presumptive | +1.5 points | +1 | +0.5 |
| exact on profit | +2 | +1.5 | +1 |
| estimate | +4 | +3 | +2 |

`checkReserve` returns `recommendedBps` = estimated need + margin, and a `tight` status when the reserve covers the estimate but not the margin. In Spain, for example, a late self-assessment costs a 1% surcharge plus 1% per month (15% plus interest after a year, art. 27 LGT), and a shortfall the AEAT finds costs 50% to 150% (art. 191 LGT); in the US an underpayment costs 7% a year of interest and nothing if last year's tax was prepaid. Anything reserved beyond what is due returns to the user after the release date.

### How far the check can be trusted

`checkReserve` returns a `precision` for every preset, shown in the table below:

| Precision | Meaning | Examples |
| --- | --- | --- |
| `exact` | The tax follows from revenue alone, or there is nothing to reserve beyond VAT | UAE, Bahrain, Monaco and the Cayman Islands (no income tax), French micro-entrepreneur, Italian forfettario, Georgia 1%, Ukraine group 3, Pakistan IT exports, Mexico RESICO, Indonesia 0.5%, Philippines 8%, Kenya turnover tax, Brazil Simples Nacional, Vietnamese households |
| `presumptive` | Progressive rates on a profit the law presumes from revenue; only personal allowances and other income change it | Portugal's simplified regime, India's section 44ADA |
| `exact-on-profit` | One rate on profit: exact once expenses are known | Estonia, Hong Kong, Puerto Rico Act 60, UAE corporate tax, Vietnamese companies |
| `estimate` | Progressive income tax with deductions and personal circumstances | Spain, Germany, the Netherlands, Ireland, the UK, the US, Canada, Australia, Japan, Korea and others |
| `none` | The tax depends on things the pack cannot know | Cayman Islands, US persons |

### Objective targets from last year's tax

Where the law sets prepayments from objective figures, the pack says how (`prepayment`) and the check returns the amount: meeting it avoids penalties whatever this year's final bill turns out to be.

| Pack | Rule | Official source |
| --- | --- | --- |
| US | 100% of last year's tax in four instalments, 110% above USD 150,000 of AGI | [IRS Publication 505](https://irs.gov/media/167296) |
| UK | Two payments on account, each half of last year's bill | [GOV.UK](https://www.gov.uk/understand-self-assessment-bill/payments-on-account) |
| Ireland | Preliminary tax: 100% of last year's tax (or 90% of this year's) | [Revenue](https://www.revenue.ie/en/self-assessment-and-self-employment/guide-to-self-assessment/what-is-preliminary-tax.aspx) |
| Germany | Quarterly prepayments set by the Finanzamt from the last assessment | [§ 37 EStG](https://www.gesetze-im-internet.de/estg/__37.html) |
| Spain | Modelo 130: 20% of the net profit since 1 January, each quarter | [AEAT](https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/folleto-actividades-economicas/3-impuesto-sobre-renta-personas-fisicas/3_7-pagos-fraccionados.html) |

```ts
checkReserve(loadRulePack('us'), 'self-employed', { revenue: 100_000, region: 'TX', lastYearTax: 20_000, lastYearIncome: 160_000 });
// prepayment: { amount: 22000, requiredBps: 2200, covered: true }: 110% of last year's tax
```

### United States

The US pack computes federal income tax for 2026 ([Rev. Proc. 2025-32](https://www.irs.gov/pub/irs-drop/rp-25-32.pdf)) after the standard deduction (USD 16,100), half of the self-employment tax and the 20% qualified business income deduction, which phases out between USD 201,750 and 276,750 of taxable income for a sole proprietor without employees. Self-employment tax is 15.3% on 92.35% of profit up to the 2026 wage base ([SSA: USD 184,500](https://www.ssa.gov/cola/factsheets/2026.html)), then 2.9%, plus 0.9% above USD 200,000. The user picks their state: the 9 states without an income tax add nothing; the others add their 2026 brackets for a single filer ([Tax Foundation, 1 January 2026](https://taxfoundation.org/data/all/state/state-income-tax-rates-2026/)). Local taxes (New York City, Maryland counties, many Ohio and Pennsylvania cities) are entered as an extra rate.

Inputs are annual and in the pack's currency: expected revenue (VAT excluded), expenses (or an activity profile with typical costs: software, consulting, creative, education, e-commerce, hospitality), fixed contributions the user already knows (a flat monthly social fee), and an extra rate for regional, state, cantonal or church tax. Estimates cover national income tax for a single self-employed person and the main social contributions, with the simplifications stated in each pack. They are for planning, not a tax calculation.

## VAT tables follow their dates

`termsFromPack` and `customRule` take the rate in force on the day the vault is created. After that, `vatUpdatePlan` tells the app what to do so the vault keeps following the table:

| Action | When | What the owner signs |
| --- | --- | --- |
| `none` | the vault charges the rate in force and no enacted change is coming | nothing |
| `schedule` | an enacted change is coming | `propose_rule_at(rule, effectiveAt)`, any time before `signBy`; the vault switches at 00:00 UTC on the change date |
| `update` | the vault's rate is out of date | `propose_rule(rule)`; it applies after the notice |
| `review` | a change is only proposed, or the preset's rate ends | nothing yet; the user chooses |

The vault keeps the user's reserves as they are; only the VAT rate changes. The contract never applies a scheduled rule before its notice period has run, and the owner can `cancel` it until it takes effect. The [testnet demo](testnet/README.md) runs this with the Thailand pack: the owner signs 7% to 10% ahead, the vault keeps 7% until the change time and charges 10% from then on without another signature. Changes on file today:

- Vietnam: the temporary 8% rate ends after 31 December 2026; vaults on it are flagged for 10%.
- Thailand: 7% until 30 September 2027, then the statutory 10% unless extended again.
- Switzerland and Liechtenstein: 8.5% from 2028, proposed and subject to a popular vote, so reported but never applied.
- Japan: food at 1% from April 2027 to March 2029 (Cabinet decision of 15 September 2026), proposed until the Diet passes it.

## VAT that follows the law with no signature

Signing each change is safe but asks something of the user. A vault can instead **follow** the Kyros Rate Registry, a public contract that lists each country's rates with the dates they apply from:

1. A maintainer reviews a change against the official source and updates the rule pack.
2. `sync-registry.mjs` publishes the change to the registry from the pack. The contract refuses any rate that would apply sooner than its fixed notice, and proposals are never published.
3. Every vault that follows that rate charges it from the legal date, with no signature. The user's reserves are not touched.

The safeguards are in the contracts. A vault only follows a registry whose notice is at least its own, so the owner always sees a change before it applies. Following changes nothing on the day it starts: the registry's rate must equal the vault's. The owner sets a ceiling, and a rate above it is ignored. `unfollow` works at once and keeps the VAT in force as the vault's own. History in the registry is final; only future entries can be corrected or withdrawn (a reform voted down).

```ts
client.followOp(vault, { registry, country: 'ES', rate: 'standard', maxBps: 2500 }); // signed once by the owner
```

## Watching the law

The [law watch](../.github/workflows/law-watch.yml) runs every Monday and opens an issue when something needs review:

1. **EU packs against the official database.** The European Commission's Taxes in Europe Database (TEDB), through its VAT Retrieval web service.
2. **EU and UK packs against an independent dataset**, [ibericode/vat-rates](https://github.com/ibericode/vat-rates).
3. **National income-tax scales against the OECD Tax Database** (Table I.1, reported by member governments), for every scale marked `"scope": "central"`; the official figures are kept in `rule-packs/watch/oecd-pit.json`.
4. **Every official page the packs cite.** The percentages and amounts on each page are compared with the last snapshot, so a new rate or threshold on a tax authority's page prompts a review in any country. Pages that refuse plain requests are read with a real browser (headless Chromium), and failing that from the Internet Archive's latest copy; the report says how each page was read.

A change is reviewed by a person before it reaches the registry; nothing changes a rate automatically from a web page.

### Review log

**30 October 2026.** Two packs added for public money on Stellar ([public-money.md](public-money.md)).

- **Bermuda.** Payroll tax 2026-27: a self-employed person pays the standard rate on what they take out of the business (0.5% for a payroll under BMD 200,000), quarterly by the 15th after each quarter (Payroll Tax Act 1995, s. 3 and 14; gov.bm). No income tax or VAT. Social insurance: BMD 75.30 a week for a self-employed person under 65 since 4 August 2025, suggested as a fixed fee per period.
- **Marshall Islands.** Net Profit Tax Act 2025 and Consumption Tax Act 2025, for tax years from 1 October 2026: a small business (under USD 300,000, not registered for consumption tax) pays 3% of gross revenue above USD 10,000 (USD 80 below), quarterly; otherwise net profit tax 16% and consumption tax 12%, monthly. Self-employed social security (16%) and health fund (7%) on 75% of gross covered earnings, up to quarterly maximums, reserved as 17.25% of revenue (ISSA, policies as of 1 January 2024).

**21 October 2026.** All 46 packs checked against official sources and the law watch report.

- **Spain.** RETA 2026 is now the official table of 15 bands of monthly net income (Orden PJC/297/2026): the fee of the user's band at its minimum base and 31.5% (28.3% common contingencies, 1.3% professional, 0.9% cessation, 0.1% training, 0.9% MEI), instead of a flat 31.4% with a floor and a cap. Packs gain `steps` for fixed amounts by band. Verifactu dates added (1 January 2027 for companies, 1 July 2027 for autónomos).
- **Luxembourg.** First reserve estimate: tax class 1 scale in force since 1 January 2025, the 7% employment fund contribution, and 2026 self-employed contributions from the CCSS (pension 17%, health 5.6% + 0.5%, accident, mutualité, dependency 1.4%) between the minimum wage and five times it. The single tax class from 2028 is noted.
- **Japan.** The food rate of 1% from 1 April 2027 to 31 March 2029 is now a bill approved by the Cabinet on 9 October 2026; it stays marked proposed until the Diet passes it.
- **2027 changes noted, estimates kept on 2026 until law:** Portugal's IRS brackets rise 3.88% (portaria of 12 October 2026; rates in the 2027 budget); Netherlands Belastingplan 2027 (box 1 36.23% / 38.16% / 49.50%, zelfstandigenaftrek EUR 900); a German draft income tax reform for 2027.
- **Compliance dates added:** UK Making Tax Digital for Income Tax (£50,000 from April 2026, £30,000 from April 2027, £20,000 from April 2028); France e-invoicing (receive from 1 September 2026, SMEs and micro-entrepreneurs issue from 1 September 2027); Germany e-invoicing (issue from 2027 above EUR 800,000 turnover, from 2028 for all; Kleinunternehmer exempt).
- **Confirmed unchanged:** EU VAT rates (TEDB), France micro BNC 25.6%, Thailand 7% to 30 September 2027, Vietnam 8% to the end of 2026, South Africa 15%, Panama 7%, Bahrain 10%.
- **Sources:** IRS Publication 505 now links the 2026 edition; holiday calendars regenerated (Spain, India and Pakistan changed).
- **Liechtenstein.** First reserve estimate: Art. 19 SteG tariff (version of 1 July 2026) with the highest communal surcharge (180%), and 12.285% AHV/IV/FAK for the self-employed in 2026.
- **Argentina.** First reserve estimates: Ganancias with ARCA's annual 2026 art. 94 scale, the ganancia no imponible and the special deduction for the self-employed, plus autónomos at category I (October 2026); the monotributo as the fee of the category for the annual revenue (services, August 2026 to January 2027). Both are indexed twice a year, so the pack is due for review every February and August.
- **United Arab Emirates.** Small Business Relief extended to tax periods ending by 31 December 2029 (Ministerial Decision No. 131 of 2026): no corporate tax up to AED 3 million of revenue when elected.
- **South Africa.** The compulsory VAT registration threshold of R2.3 million (voluntary R120,000) is in force since 1 April 2026; the note said it was still pending.
- **Bahrain.** A draft 10% corporate income tax on local businesses is noted; not law.
- **Pages the law watch flagged as changed** (the UAE, Irish, Panamanian and South African tax authorities' home pages and Bahrain's VAT portal page): checked by hand. The changed figures were news items (a customs seizure, revenue statistics, other notices), not rates; following them up found the UAE, South Africa and Bahrain updates above.
- **Fixed contributions** the user enters are now deducted before income tax where the pack's own contributions are.

## Moving to another country

`changeCountryPlan` turns a move into steps. With the same calendar, the vault takes the new country's rule with the usual notice. With a different calendar, the user gets a new vault from the new pack and moves their inbox to it with `propose_vault`: the payment address stays the same, it pays into the new vault after the notice, and the old vault keeps its reserves and releases them on its own dates. No locked money is moved.

## How the calendar is chosen

Each tax can be paid from the vault to the tax-payment destination at any time. The due date only decides when what is left of that tax goes back to the owner, so every bucket has its own: VAT on its return date for the period, the income-tax reserve on the annual payment date of its fiscal year (where the fiscal year is not the calendar year, as in India, Pakistan, Australia, South Africa or the UK, the date is counted from the fiscal year). A date falling on a weekend or holiday moves the country's way for the date shown, and forward for the lock, so the lock never opens before the real deadline. Where the final date depends on the tax office's assessment, the pack uses the latest likely date and the owner can set the real one from the notice.

<!-- packs:start -->
## Jurisdictions (52)

| Pack | Jurisdiction | Currency | Consumption tax in force | Calendar | Presets (precision of the reserve check) | Sources |
| --- | --- | --- | --- | --- | --- | --- |
| [AD](../rule-packs/ad.json) | Andorra | EUR | IGI 4.5% / 1% | Months6; VAT: day 20 of month +0; income: 09-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `not-igi-registered` (estimate) | 1 official, 0 checked 2026-10-17 |
| [AE](../rule-packs/ae.json) | United Arab Emirates | AED | VAT 5% | Quarter; VAT: 28 days after the period; income: 09-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `vat-only` (exact), `vat-and-corporate-tax` (exact on profit) | 2 official, 2 checked 2026-10-21 |
| [AR](../rule-packs/ar.json) | Argentina | ARS | IVA 27% / 21% / 10.5% | Month; VAT: day 25 of month +0; income: 06-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `responsable-inscripto` (estimate), `exportacion-servicios` (estimate), `monotributo` (exact) | 3 official, 6 checked 2026-11-17 |
| [AT](../rule-packs/at.json) | Austria | EUR | USt 20% / 13% / 10% | Quarter; VAT: day 15 of month +1; income: 09-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `reduced-vat` (estimate), `intermediate-vat` (estimate), `kleinunternehmer` (estimate) | 3 official, 3 checked 2026-12-03 |
| [AU](../rule-packs/au.json) | Australia | AUD | GST 10% | Quarter; VAT: day 28 of month +0; 28 of +1 for periods ending in month 12; income: 10-31 of FY+1 (FY from 07-01); weekend/holiday: next working day | `gst` (estimate), `not-gst-registered` (estimate) | 2 official, 2 checked 2026-10-17 |
| [BE](../rule-packs/be.json) | Belgium | EUR | TVA/BTW 21% / 12% / 6% | Quarter; VAT: day 25 of month +0; income: 06-30 of FY+2; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `intermediate-vat` (estimate), `reduced-vat` (estimate), `franchise` (estimate) | 3 official, 3 checked 2026-12-03 |
| [BH](../rule-packs/bh.json) | Bahrain | BHD | VAT 10% | Quarter; VAT: day 31 of month +0; income: day 31 of month +0; weekend/holiday: no move (shown: working day before) (not verified) | `vat-only` (exact), `not-vat-registered` (exact) | 1 official, 2 checked 2026-10-21 |
| [BM](../rule-packs/bm.json) | Bermuda | BMD | none | Quarter; income: day 15 of month +0; weekend/holiday: no move (shown: working day before) (not verified) | `self-employed` (exact on profit) | 4 official, 4 checked 2026-10-30 |
| [BR](../rule-packs/br.json) | Brazil | BRL | ISS / CBS / IBS: see notes | Month; income: 05-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `simples-anexo-iii` (exact), `simples-anexo-v` (exact), `pessoa-fisica` (estimate) | 1 official, 2 checked 2026-12-01 |
| [BS](../rule-packs/bs.json) | The Bahamas | BSD | VAT 10% | Quarter; VAT: 21 days after the period; income: 21 days after the period; weekend/holiday: no move (shown: working day before) (not verified) | `vat-only` (exact) | 0 official, 0 checked 2026-10-17 |
| [CA](../rule-packs/ca.json) | Canada | CAD | GST/HST 15% / 14.98% / 14% / 13% / 5% | Year; VAT: 04-30 of FY+1; income: 04-30 of FY+1; weekend/holiday: next working day | `gst` (estimate), `hst-13` (estimate), `hst-14` (estimate), `hst-15` (estimate), `gst-qst` (estimate), `small-supplier` (estimate) | 3 official, 3 checked 2026-10-17 |
| [CH](../rule-packs/ch.json) | Switzerland | CHF | MWST / TVA / IVA 8.1% / 3.8% / 2.6% | Quarter; VAT: 60 days after the period; income: 12-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `reduced-vat` (estimate), `accommodation-vat` (estimate), `not-vat-registered` (estimate) | 4 official, 3 checked 2026-12-03 |
| [CO](../rule-packs/co.json) | Colombia | COP | IVA 19% / 5% | Months4; VAT: day 31 of month +0; income: 10-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `responsable-iva` (estimate), `no-responsable-iva` (estimate) | 2 official, 1 checked 2026-10-17 |
| [CY](../rule-packs/cy.json) | Cyprus | EUR | VAT 19% / 9% / 5% | Quarter; VAT: day 10 of month +1; income: 01-31 of FY+2; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `reduced-vat` (estimate), `not-vat-registered` (estimate) | 1 official, 1 checked 2026-10-17 |
| [DE](../rule-packs/de.json) | Germany | EUR | USt 19% / 7% | Quarter; VAT: day 10 of month +0; income: 12-31 of FY+1; weekend/holiday: next working day | `standard` (estimate), `reduced-vat` (estimate), `small-business` (estimate) | 3 official, 2 checked 2026-10-21 |
| [EE](../rule-packs/ee.json) | Estonia | EUR | Käibemaks 24% / 13% / 9% | Month; VAT: day 20 of month +0; income: 10-01 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (exact on profit), `accommodation-vat` (exact on profit), `not-vat-registered` (exact on profit) | 2 official, 1 checked 2026-10-17 |
| [ES](../rule-packs/es.json) | Spain | EUR | IVA 21% / 10% / 7% / 4% / 3% | Quarter; VAT: day 20 of month +0; 30 of +0 for periods ending in month 12; income: 06-30 of FY+1; weekend/holiday: next working day | `general` (estimate), `reduced-vat` (estimate), `super-reduced-vat` (estimate), `no-vat` (estimate), `vat-only` (exact), `canarias-igic` (estimate), `canarias-igic-reduced` (estimate) | 18 official, 22 checked 2026-10-21 |
| [FR](../rule-packs/fr.json) | France | EUR | TVA 20% / 10% / 5.5% / 2.1% | Quarter; VAT: 05-05 of FY+1; income: day 31 of month +0; weekend/holiday: next working day | `micro-bnc` (exact), `micro-bnc-vl` (exact), `micro-bic-services` (exact), `micro-bnc-vat` (exact) | 2 official, 2 checked 2026-10-21 |
| [GB](../rule-packs/gb.json) | United Kingdom | GBP | VAT 20% / 5% | Quarter; VAT: day 7 of month +1; income: 01-31 of FY+2 (FY from 04-06); weekend/holiday: working day before | `standard` (estimate), `reduced-vat` (estimate), `not-vat-registered` (estimate) | 3 official, 4 checked 2026-10-21 |
| [GE](../rule-packs/ge.json) | Georgia | GEL | VAT 18% | Month; VAT: day 15 of month +0; income: day 15 of month +0; weekend/holiday: no move (shown: working day before) (not verified) | `small-business` (exact), `small-business-vat` (exact) | 1 official, 0 checked 2026-10-17 |
| [HK](../rule-packs/hk.json) | Hong Kong | HKD | none | Quarter; income: 04-30 of FY+2 (FY from 04-01); weekend/holiday: no move (shown: working day before) (not verified) | `profits-tax` (exact on profit) | 2 official, 1 checked 2026-10-17 |
| [ID](../rule-packs/id.json) | Indonesia | IDR | PPN 12% / 11% | Month; VAT: day 31 of month +0; income: 03-31 of FY+1; weekend/holiday: next working day | `umkm-final` (exact), `pkp-umkm` (exact), `regular` (estimate) | 3 official, 2 checked 2026-10-17 |
| [IE](../rule-packs/ie.json) | Ireland | EUR | VAT 23% / 13.5% / 9% | Months2; VAT: day 23 of month +0; income: 11-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `reduced-vat` (estimate), `second-reduced-vat` (estimate), `not-vat-registered` (estimate) | 4 official, 4 checked 2026-12-03 |
| [IN](../rule-packs/in.json) | India | INR | GST 40% / 18% / 5% | Quarter; VAT: day 24 of month +0; income: 07-31 of FY+1 (FY from 04-01); weekend/holiday: no move (shown: working day before) (not verified) | `presumptive-gst` (presumptive), `presumptive-export` (presumptive), `regular-gst` (estimate) | 1 official, 0 checked 2026-11-17 |
| [IT](../rule-packs/it.json) | Italy | EUR | IVA 22% / 10% / 5% / 4% | Quarter; VAT: day 20 of month +1; 16 of +2 for periods ending in month 12; income: 07-31 of FY+1; weekend/holiday: next working day | `forfettario` (exact), `forfettario-startup` (exact), `ordinario` (estimate) | 2 official, 1 checked 2026-11-17 |
| [JP](../rule-packs/jp.json) | Japan | JPY | Consumption tax 10% / 8%; changes 2027-04-01 (proposed), 2029-04-01 (proposed) | Year; VAT: 03-31 of FY+1; income: 03-15 of FY+1; weekend/holiday: next working day | `taxable` (estimate), `exempt` (estimate) | 2 official, 4 checked 2026-11-17 |
| [KE](../rule-packs/ke.json) | Kenya | KES | VAT 16% | Month; VAT: day 20 of month +0; income: 06-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `turnover-tax` (exact), `vat` (estimate), `no-vat` (estimate) | 1 official, 0 checked 2026-10-17 |
| [KR](../rule-packs/kr.json) | South Korea | KRW | VAT 10% | Months6; VAT: day 25 of month +0; income: 05-31 of FY+1; weekend/holiday: next working day | `general` (estimate), `vat-exempt-freelancer` (estimate) | 1 official, 0 checked 2026-10-17 |
| [KY](../rule-packs/ky.json) | Cayman Islands | KYD | VAT: see notes | Quarter; income: 06-15 of FY+1; weekend/holiday: next working day | `no-tax` (exact), `us-person` (none) | 1 official, 1 checked 2026-10-17 |
| [LI](../rule-packs/li.json) | Liechtenstein | CHF | MWST 8.1% / 3.8% / 2.6% | Quarter; VAT: 60 days after the period; income: 12-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `reduced-vat` (estimate), `accommodation-vat` (estimate), `not-vat-registered` (estimate) | 3 official, 5 checked 2026-11-30 |
| [LU](../rule-packs/lu.json) | Luxembourg | EUR | TVA 17% / 14% / 8% / 3% | Year; VAT: day 31 of month +1; income: 12-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `intermediate-vat` (estimate), `reduced-vat` (estimate), `franchise` (estimate) | 1 official, 3 checked 2026-10-21 |
| [MC](../rule-packs/mc.json) | Monaco | EUR | TVA 20% / 10% / 5.5% / 2.1% | Quarter; VAT: day 24 of month +0; income: 03-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (exact), `reduced-vat` (exact), `isb` (exact on profit) | 1 official, 1 checked 2026-10-17 |
| [MH](../rule-packs/mh.json) | Marshall Islands | USD | Consumption tax 12% | Quarter; income: day 31 of month +0; weekend/holiday: no move (shown: working day before) (not verified) | `gross-revenue` (exact), `consumption-tax` (exact on profit) | 4 official, 4 checked 2026-10-30 |
| [MT](../rule-packs/mt.json) | Malta | EUR | VAT 18% / 7% / 5% | Quarter; VAT: day 15 of month +1; income: 06-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (estimate), `reduced-vat` (estimate), `article-11` (estimate) | 2 official, 1 checked 2026-10-17 |
| [MX](../rule-packs/mx.json) | México | MXN | IVA 16% / 8% | Month; VAT: day 17 of month +0; income: 04-30 of FY+1; weekend/holiday: next working day | `resico` (exact), `resico-frontera` (exact), `resico-exportacion` (exact), `actividad-empresarial` (estimate) | 1 official, 2 checked 2026-12-01 |
| [NG](../rule-packs/ng.json) | Nigeria | NGN | VAT 7.5% | Month; VAT: day 21 of month +0; income: 03-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `freelancer` (estimate), `vat-registered` (estimate) | 0 official, 1 checked 2026-10-17 |
| [NL](../rule-packs/nl.json) | Netherlands | EUR | BTW 21% / 9% | Quarter; VAT: day 31 of month +0; income: 12-31 of FY+1; weekend/holiday: no move (shown: working day before) | `standard` (estimate), `reduced-vat` (estimate), `kor` (estimate) | 2 official, 1 checked 2026-10-21 |
| [PA](../rule-packs/pa.json) | Panama | USD | ITBMS 7% | Month; VAT: day 15 of month +0; income: 03-15 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `itbms` (estimate), `itbms-foreign-source` (exact), `no-itbms` (estimate) | 1 official, 0 checked 2026-10-17 |
| [PH](../rule-packs/ph.json) | Philippines | PHP | VAT 12% | Quarter; VAT: day 25 of month +0; income: 04-15 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `eight-percent` (exact), `graduated-non-vat` (estimate), `vat-registered` (estimate) | 1 official, 0 checked 2026-10-17 |
| [PK](../rule-packs/pk.json) | Pakistan | PKR | Sales tax 18% | Month; VAT: day 18 of month +0; income: 09-30 of FY+1 (FY from 07-01); weekend/holiday: no move (shown: working day before) (not verified) | `it-export-pseb` (exact), `it-export` (exact), `local-services` (estimate) | 1 official, 0 checked 2026-10-17 |
| [PL](../rule-packs/pl.json) | Poland | PLN | VAT 23% / 8% / 5% | Month; VAT: day 25 of month +0; income: 04-30 of FY+1; weekend/holiday: next working day | `liniowy` (exact on profit), `skala` (estimate), `ryczalt-it` (exact on profit), `ryczalt-services` (exact on profit), `vat-exempt-ryczalt-it` (exact on profit), `reduced-vat` (exact on profit) | 3 official, 3 checked 2026-12-03 |
| [PR](../rule-packs/pr.json) | Puerto Rico | USD | IVU 11.5% / 4% | Month; VAT: day 20 of month +0; income: 04-15 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `act-60-export-services` (exact on profit), `ivu` (estimate), `b2b-services` (estimate) | 2 official, 1 checked 2026-10-17 |
| [PT](../rule-packs/pt.json) | Portugal | EUR | IVA 23% / 13% / 6% | Quarter; VAT: day 25 of month +1; 25 of +2 for periods ending in month 6; income: 08-31 of FY+1; weekend/holiday: next working day | `standard` (presumptive), `intermediate-vat` (presumptive), `reduced-vat` (presumptive), `vat-exempt` (presumptive) | 5 official, 2 checked 2026-12-03 |
| [SE](../rule-packs/se.json) | Sweden | SEK | Moms 25% / 12% / 6% | Quarter; VAT: day 12 of month +1; 17 of +1 for periods ending in month 6; income: 02-12 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `standard` (exact on profit), `reduced-vat` (exact on profit), `reduced-6-vat` (exact on profit), `vat-exempt` (exact on profit) | 3 official, 3 checked 2026-12-03 |
| [SG](../rule-packs/sg.json) | Singapore | SGD | GST 9% | Quarter; VAT: day 31 of month +0; income: 12-31 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `gst` (estimate), `not-gst-registered` (estimate) | 1 official, 0 checked 2026-10-17 |
| [SV](../rule-packs/sv.json) | El Salvador | USD | IVA 13% | Month; VAT: day 15 of month +0; income: 04-30 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `iva` (estimate), `exportacion` (estimate) | 1 official, 0 checked 2026-10-17 |
| [TH](../rule-packs/th.json) | Thailand | THB | VAT 7%; changes 2027-10-01 | Month; VAT: day 23 of month +0; income: 04-08 of FY+1; weekend/holiday: no move (shown: working day before) (not verified) | `vat-registered` (estimate), `not-vat-registered` (estimate) | 1 official, 2 checked 2026-10-17 |
| [TR](../rule-packs/tr.json) | Türkiye | TRY | KDV 20% / 10% / 1% | Month; VAT: day 28 of month +0; income: 07-31 of FY+1; weekend/holiday: next working day | `kdv-standard` (estimate), `kdv-reduced` (estimate), `export-services` (estimate) | 1 official, 0 checked 2026-10-17 |
| [UA](../rule-packs/ua.json) | Ukraine | UAH | VAT (ПДВ) 20% / 14% / 7% | Quarter; VAT: day 30 of month +0; income: 50 days after the period; weekend/holiday: no move (shown: working day before) (not verified) | `fop-group-3` (exact), `fop-group-3-vat` (exact) | 1 official, 0 checked 2026-10-17 |
| [US](../rule-packs/us.json) | United States | USD | none | Quarter; VAT: day 20 of month +0; income: 04-15 of FY+1; weekend/holiday: next working day | `self-employed` (estimate), `with-sales-tax-example` (estimate) | 5 official, 1 checked 2026-10-21 |
| [VN](../rule-packs/vn.json) | Vietnam | VND | VAT (GTGT) 10% / 8% / 5%; changes 2027-01-01 | Quarter; VAT: day 31 of month +0; income: day 31 of month +0; weekend/holiday: no move (shown: working day before) (not verified) | `household-services` (exact), `company-vat` (exact on profit), `company-vat-8` (exact on profit) | 1 official, 1 checked 2026-10-17 |
| [ZA](../rule-packs/za.json) | South Africa | ZAR | VAT 15% | Months2; VAT: day 31 of month +0; income: 01-31 of FY+2 (FY from 03-01); weekend/holiday: working day before | `vat` (estimate), `not-vat-registered` (estimate) | 4 official, 4 checked 2026-10-21 |
<!-- packs:end -->

## Coverage

- **Crypto hubs and friendly regimes:** UAE, Switzerland, Singapore, Hong Kong, Malta, Cyprus (8% on crypto gains from 2026), Estonia, Portugal, Georgia, Andorra, El Salvador, Panama (territorial), Puerto Rico (Act 60), the Bahamas (no income tax).
- **Highest crypto adoption** (Chainalysis 2025 Global Crypto Adoption Index): India, the United States, Pakistan, Vietnam, Brazil, Nigeria, Indonesia, Ukraine, the Philippines, the United Kingdom, Japan, Argentina, South Korea, Thailand; plus Türkiye, Mexico, Colombia, Kenya and South Africa.
- **Major economies:** Germany, France, Italy, Spain, the Netherlands, Ireland, Luxembourg, Canada, Australia.
- **Public money on Stellar:** Bermuda (a digital dollar announced on Stellar; taxes accepted in USDC) and the Marshall Islands (USDM1, a digital sovereign bond on Stellar).

Russia is not included: sanctions restrict the stablecoin and anchor services a vault depends on. Jurisdictions with no tax on income and no consumption tax need no vault beyond what US persons owe (the Cayman Islands pack covers that case).

Rule packs are information, not tax advice. The user confirms the percentages; the vault enforces what the user chose.
