/**
 * Jurisdictions and their packs, as the tax engine's API serves them (tax-service.ts): only the
 * public view of a pack (names, currency, VAT tables, calendar, presets' reserve split). The
 * app ships no pack: without the engine there is no country to choose.
 */
import { engineJurisdictions, enginePack, type HolidayData, type RulePack } from 'kyros';
import { getLang, locale } from './i18n';

const packs = new Map<string, Promise<{ pack: RulePack; holidays?: HolidayData }>>();
function fetchPack(id: string) {
  let p = packs.get(id);
  if (!p) {
    p = enginePack(id);
    // A failure is not cached: the next screen asks again.
    p.catch(() => packs.delete(id));
    packs.set(id, p);
  }
  return p;
}

/** The public holidays of a pack's jurisdiction, if the engine has them. */
export async function loadHolidays(id: string): Promise<HolidayData | undefined> {
  return (await fetchPack(id)).holidays;
}

const cache = new Map<string, Intl.DisplayNames>();
function names(): Intl.DisplayNames {
  const l = getLang();
  if (!cache.has(l)) cache.set(l, new Intl.DisplayNames([l], { type: 'region' }));
  return cache.get(l)!;
}

export interface CountryOption {
  id: string;
  country: string;
  name: string;
}

let ids: Promise<string[]> | undefined;
/** Every jurisdiction the engine offers, named and sorted in the user's language. */
export async function countries(): Promise<CountryOption[]> {
  ids ??= engineJurisdictions().then((l) => l.map((j) => j.id));
  ids.catch(() => (ids = undefined));
  return (await ids)
    .map((id) => ({ id, country: id.toUpperCase(), name: names().of(id.toUpperCase()) ?? id.toUpperCase() }))
    .sort((a, b) => a.name.localeCompare(b.name, locale()));
}

export async function loadPack(id: string): Promise<RulePack> {
  return (await fetchPack(id)).pack;
}

export function countryName(code: string): string {
  return names().of(code) ?? code;
}
