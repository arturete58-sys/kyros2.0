/** What a deployment checks before it sends anything: the rule data is there and readable, and what the uploads would cost. */
import { Operation } from '@stellar/stellar-sdk';
import type { KyrosClient } from '../client.js';
import { listRulePacks, loadHolidays, loadRulePack, type RulePack } from '../rulepacks.js';
import type { HolidayData } from '../workdays.js';

export interface RuleData { pack: RulePack; holidays?: HolidayData }

/** Every rule pack with its holidays, read and checked. Throws when there is none: the registry would stay empty. */
export function readRuleData(): RuleData[] {
  const all = listRulePacks().map((id) => ({ pack: loadRulePack(id), holidays: loadHolidays(id) }));
  if (!all.length) throw new Error('there are no rule packs: nothing is sent');
  if (!all.some((x) => x.holidays)) throw new Error('there are no public holidays: nothing is sent');
  return all;
}

const xlm = (stroops: bigint) => `${stroops / 10_000_000n}.${String(stroops % 10_000_000n).padStart(7, '0')}`;

/** The most each upload would cost, in XLM, from a simulation: nothing is signed or sent. */
export async function simulateUploads(client: Pick<KyrosClient, 'prepare'>, deployer: string, wasm: Record<string, Buffer>): Promise<{ each: [string, string][]; totalXlm: string }> {
  const each: [string, string][] = [];
  let total = 0n;
  for (const [name, code] of Object.entries(wasm)) {
    const tx = await client.prepare(deployer, Operation.uploadContractWasm({ wasm: code }));
    total += BigInt(tx.fee);
    each.push([name, xlm(BigInt(tx.fee))]);
  }
  return { each, totalXlm: xlm(total) };
}
