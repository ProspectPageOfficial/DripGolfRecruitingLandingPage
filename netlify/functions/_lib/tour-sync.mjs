/**
 * Keep a linked golfer page's rankings and age current from the Drip Golf Tour.
 *
 * Tournaments and scoring stats are read live by the page itself, but the
 * JGS, TUGR and Drip Golf ranks and the golfer's age were saved once, at
 * sign-up, and never moved. JGS ranks change weekly and College Best Fit
 * scores on that rank, so a stale rank means stale fit scores.
 *
 * /api/golfer calls syncFromTour() for a page linked to a tour profile. At
 * most once a day per golfer it reads the tour profile (and this season's
 * standings, for the Drip Golf rank) and writes the fresh values into the
 * page's saved data, so the page, resume, dashboard and Best Fit all follow.
 *
 * What it never overrides:
 *   - Rankings the owner typed in themselves (/api/golf-stats). Those are
 *     layered on top by /api/golfer, so they keep winning.
 *   - An age the parent changed by hand. Age only moves when the saved age is
 *     empty or is still the one this sync wrote last time.
 * A tour value that cannot be read (site down, page redesigned) changes
 * nothing: it is left as it was, never blanked.
 */
import { PLAYER_ID, profileUrl, standingsUrl, parseProfile, parseStandings } from "../../../js/data/dripgolf.js";
import { page as fetchTourPage } from "../drip-golf.mjs";

export const SYNC_KEY = "tour-sync";
export const SYNC_EVERY_MS = 24 * 60 * 60 * 1000;

const rankNumber = (r) => {
  const n = Number((String(r ?? "").match(/\d+/) || [""])[0]);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const plainAge = (a) => String(a ?? "").replace(/^Age:\s*/i, "").trim();

/**
 * @param store  the golfer's document store (_lib/tenant.mjs)
 * @param tourPlayerId  the linked tour profile
 * @returns {Promise<boolean>} true when it read the tour and saved what it found
 */
export async function syncFromTour(store, tourPlayerId, { now = Date.now(), fetchPage = fetchTourPage } = {}) {
  const id = String(tourPlayerId || "");
  if (!PLAYER_ID.test(id)) return false;
  const last = (await store.get(SYNC_KEY)) || {};
  if (last.playerId === id && now - Date.parse(last.at || 0) < SYNC_EVERY_MS) return false;

  const prof = parseProfile(await fetchPage(profileUrl(id)));
  let dripRank = null;
  try {
    const row = parseStandings(await fetchPage(standingsUrl())).find((p) => p.id === id);
    dripRank = row ? rankNumber(row.rank) : null;
  } catch { /* standings unreachable: keep the Drip Golf rank we have */ }

  const fresh = {};
  if (Number.isFinite(prof.jgsRank)) fresh["Overall JGS Rank"] = String(prof.jgsRank);
  if (Number.isFinite(prof.tugrRank)) fresh["TUGR Rank"] = String(prof.tugrRank);
  if (dripRank) fresh["Drip Golf Rank"] = String(dripRank);

  if (Object.keys(fresh).length) {
    const portfolio = (await store.get("portfolio")) || {};
    const golf = portfolio.golf || {};
    await store.setJSON("portfolio", { ...portfolio, golf: { ...golf, stats: { ...(golf.stats || {}), ...fresh } } });
  }

  // Age: only when the parent has not set their own.
  let age = last.playerId === id ? last.age ?? null : null;
  if (Number.isFinite(prof.age)) {
    const personal = (await store.get("personal-overrides")) || {};
    const saved = plainAge(personal.age);
    const untouched = saved === "" || (age != null && saved === String(age));
    if (untouched && saved !== String(prof.age)) {
      await store.setJSON("personal-overrides", { ...personal, age: String(prof.age) });
    }
    if (untouched || saved === String(prof.age)) age = prof.age;
  }

  await store.setJSON(SYNC_KEY, { playerId: id, at: new Date(now).toISOString(), age, ...fresh });
  return true;
}
