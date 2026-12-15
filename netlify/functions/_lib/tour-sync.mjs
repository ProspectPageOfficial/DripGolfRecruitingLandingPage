/**
 * Keep a linked golfer page's rankings and age current from the Drip Golf Tour.
 *
 * Tournaments and scoring stats are read live by the page itself, but the
 * JGS, TUGR and Drip Golf ranks and the golfer's age were saved once, at
 * sign-up, and never moved. JGS ranks change weekly and College Best Fit
 * scores on that rank, so a stale rank means stale fit scores.
 *
 * Two callers:
 *   - the nightly job (_lib/tour-jobs.mjs, 3:15 AM Eastern) refreshes every
 *     linked page with `force`, sharing one standings read across them all;
 *   - /api/golfer, when a page is viewed and has not synced in a day.
 * It reads the tour profile (JGS and TUGR rank, age) and this season's
 * standings (Drip Golf rank, scoring average) and writes the fresh values
 * into the page's saved data, so the page, resume, dashboard and Best Fit
 * all follow. JGS and TUGR cannot be typed in by the family (/api/golf-stats).
 *
 * What it never overrides:
 *   - An age the parent changed by hand. Age only moves when the saved age is
 *     empty or is still the one this sync wrote last time.
 * A tour value that cannot be read (site down, page redesigned) changes
 * nothing: it is left as it was, never blanked.
 */
import {
  PLAYER_ID, profileUrl, standingsUrl, parseProfile, parseStandings, autoMatch, mergeRosters, directoryPlayers,
} from "../../../js/data/dripgolf.js";
import { DRIP_HISTORY } from "../../../js/data/dripgolf-history.js";
import { DRIP_DIRECTORY } from "../../../js/data/dripgolf-directory.js";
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
export async function syncFromTour(store, tourPlayerId, {
  now = Date.now(), fetchPage = fetchTourPage,
  force = false,       // the nightly job: refresh even inside the day
  standings,           // parsed standings to share across many golfers
} = {}) {
  const id = String(tourPlayerId || "");
  if (!PLAYER_ID.test(id)) return false;
  const last = (await store.get(SYNC_KEY)) || {};
  if (!force && last.playerId === id && now - Date.parse(last.at || 0) < SYNC_EVERY_MS) return false;

  const prof = parseProfile(await fetchPage(profileUrl(id)));
  let dripRank = null;
  let scoringAvg = null;
  try {
    const rows = standings ?? parseStandings(await fetchPage(standingsUrl()));
    const row = rows.find((p) => p.id === id);
    dripRank = row ? rankNumber(row.rank) : null;
    scoringAvg = row && Number.isFinite(row.scoringAvg) ? row.scoringAvg : null;
  } catch { /* standings unreachable: keep the Drip Golf rank we have */ }

  const fresh = {};
  if (Number.isFinite(prof.jgsRank)) fresh["Overall JGS Rank"] = String(prof.jgsRank);
  if (Number.isFinite(prof.tugrRank)) fresh["TUGR Rank"] = String(prof.tugrRank);
  if (dripRank) fresh["Drip Golf Rank"] = String(dripRank);
  // This season's average on the tour. Between seasons the golfer has no row
  // yet, so the last known average stays.
  if (scoringAvg != null) fresh["Scoring Average"] = scoringAvg.toFixed(2);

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

export const LINK_KEY = "golf-scoring";
const AUTO_CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/**
 * A page with no linked tour profile gets one saved when the golfer matches
 * exactly one tour player (autoMatch: same full name, and hometown or class
 * year agreeing, nothing disagreeing). The page already matched this way on
 * screen to show tournaments; saving it lets the rank refresh (here and the
 * nightly job) reach the page too. Never when the owner removed a link
 * (`tourOff`). A page with no match is checked again at most once a day.
 *
 * @param store  the golfer's document store
 * @param db     for tour_players (players found since the shipped snapshot)
 * @returns {Promise<string|null>} the linked tour player id, if any
 */
export async function autoLinkTour(store, db, { now = Date.now() } = {}) {
  const link = (await store.get(LINK_KEY)) || {};
  if (link.tourPlayerId) return String(link.tourPlayerId);
  if (link.tourOff) return null;
  if (link.autoCheckedAt && now - Date.parse(link.autoCheckedAt) < AUTO_CHECK_EVERY_MS) return null;

  const personal = (await store.get("personal-overrides")) || {};
  const page = ((await store.get("portfolio")) || {}).personal || {};
  const who = {
    name: personal.name || page.name,
    hometown: personal.hometown || page.hometown,
    classYear: personal.class_year || page.class_year,
  };
  let found = [];
  try { found = directoryPlayers((await db.listTourPlayers()).map((r) => [r.id, r.name, r.seasons, r.hometown, r.class_year])); }
  catch { /* tour_players unavailable: the shipped lists still match */ }
  const match = autoMatch(mergeRosters([], DRIP_HISTORY, [...found, ...directoryPlayers(DRIP_DIRECTORY)]), who);

  if (!match) {
    await store.setJSON(LINK_KEY, { ...link, autoCheckedAt: new Date(now).toISOString() });
    return null;
  }
  const { autoCheckedAt, ...rest } = link;
  await store.setJSON(LINK_KEY, { ...rest, tourPlayerId: match.id, autoLinked: true });
  return match.id;
}
