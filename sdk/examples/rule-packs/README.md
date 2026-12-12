# Example rule pack

`xx.json` is a fictional pack with made-up figures. It shows the format the SDK reads
(`RulePack` in `src/rulepacks.ts`, `src/pack-types.ts`) and the SDK's tests use it.

The real packs are published apart from this repository. To use them, point
`KYROS_RULE_PACKS` at the folder that holds them:

```sh
KYROS_RULE_PACKS=/path/to/rule-packs node my-script.js
```

`loadRulePack('xx')` then reads `xx.json` from that folder, and `loadHolidays('xx')` reads
`holidays/xx.json` if it exists.
