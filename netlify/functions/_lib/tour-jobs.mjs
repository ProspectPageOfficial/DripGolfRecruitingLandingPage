/**
 * The scheduled Drip Golf Tour jobs (netlify/functions/tour-hourly.mjs,
 * tour-nightly.mjs, tour-sweep.mjs). Times are Eastern; Netlify schedules run
 * on UTC, so in summer each job runs an hour later by the clock.
 *
 *   HOURLY, at 20 past: find new tour players. Reads the schedule, every
 *     tournament's field and this season's standings; any player id the site
 *     has never seen gets its profile read once (name, hometown, class year)
 *     and is saved to tour_players, which the sign-up name search reads.
 *   NIGHTLY, 3:15-3:55 AM: refresh every linked golfer page's JGS, TUGR and
 *     Drip Golf ranks, scoring average and age (_lib/tour-sync.mjs). A queue
 *     in tour_state lets the night's work span several short runs.
 *   WEEKLY, Monday 1:00-4:50 AM (every 10 min, skipping :20): a safety sweep through the players page's
 *     search box (8 results per search), in slices, for anyone registered on
 *     the tour who has not entered an event yet.
 *
 * Every run must finish inside Netlify's 30-second limit, so each one works
 * until its time budget is spent and leaves the rest in tour_state for the
 * next run. The tour site being down, slow or redesigned never blanks saved
 * data: an empty or unreadable page means nothing is written, and the run is
 * logged (tour_runs) so it shows up.
 */
import {
  PLAYER_ID, profileUrl, standingsUrl, scheduleUrl, tournamentUrl, playerSearchUrl,
  parseProfile, parseProfileName, parseStandings, parseTournamentIds, parseProfileIds, parsePlayerSearch,
} from "../../../js/data/dripgolf.js";
import { DRIP_DIRECTORY } from "../../../js/data/dripgolf-directory.js";
import { DRIP_HISTORY } from "../../../js/data/dripgolf-history.js";
import { page as fetchTourPage } from "../drip-golf.mjs";
import { golferStore } from "./db.mjs";
import { syncFromTour } from "./tour-sync.mjs";

/** Stop starting new work this long into a run; Netlify stops it at 30s. */
export const RUN_BUDGET_MS = 22_000;
const CONCURRENCY = 4;
const MAX_TOURNAMENTS = 60;
const PROFILE_ATTEMPTS = 3;

/** "2026-12-14" for the Eastern date of `now`. */
export const easternDate = (now = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now));

/** Run `work` over `items`, a few at a time, starting nothing after `deadline`. */
async function pool(items, work, deadline, clock) {
  const queue = [...items];
  const left = [];
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      if (clock() >= deadline) { left.push(...queue.splice(0)); return; }
      await work(queue.shift());
    }
  }));
  return left;
}

/** Every player the site already knows: the shipped snapshots plus tour_players. */
async function knownPlayers(db) {
  const saved = await db.listTourPlayers();
  const ids = new Set([...DRIP_DIRECTORY.map((r) => r[0]), ...DRIP_HISTORY.map((p) => p.id), ...saved.map((p) => p.id)]);
  const names = [...DRIP_DIRECTORY.map((r) => r[1]), ...DRIP_HISTORY.map((p) => p.name), ...saved.map((p) => p.name)];
  return { ids, saved, names };
}

/** A hometown is "City, ST"; anything with a number (a street address, a ZIP) is not published. */
const cleanTown = (t) => (t && !/\d/.test(t) ? t : null);

/** A tour profile page -> a tour_players row, or null if it can't be read. */
function rowFromProfile(id, html, source) {
  const name = parseProfileName(html);
  if (!name) return null;
  const prof = parseProfile(html);
  return { id, name, hometown: cleanTown(prof.hometown), class_year: prof.classYear || null, source };
}

/* ------------------------------------------------------------------ hourly */

export async function runHourly({ db, fetchPage = fetchTourPage, clock = Date.now, budgetMs = RUN_BUDGET_MS } = {}) {
  const deadline = clock() + budgetMs;
  const summary = { tournaments: 0, fieldPlayers: 0, newPlayers: 0, pending: 0, errors: 0 };
  const { ids: known } = await knownPlayers(db);
  const state = (await db.getTourState("hourly")) || {};
  const pending = new Map(Object.entries(state.pending || {})); // id -> { attempts, source, name?, seasons? }

  // 1. This season's standings: name, hometown and class year are right there.
  const fresh = [];
  try {
    for (const p of parseStandings(await fetchPage(standingsUrl()))) {
      if (known.has(p.id) || fresh.some((r) => r.id === p.id)) continue;
      fresh.push({ id: p.id, name: p.name, hometown: cleanTown(p.hometown), class_year: p.classYear || null, source: "standings" });
    }
  } catch { summary.errors++; }

  // 2. Every tournament's field: entrants show up here before any standings.
  let tournaments = [];
  try { tournaments = parseTournamentIds(await fetchPage(scheduleUrl())).slice(0, MAX_TOURNAMENTS); }
  catch { summary.errors++; }
  summary.tournaments = tournaments.length;
  // Start where the last run stopped, so every field gets read even when one
  // run's time runs out partway through the list.
  const offset = tournaments.length ? (state.offset || 0) % tournaments.length : 0;
  const ordered = [...tournaments.slice(offset), ...tournaments.slice(0, offset)];
  const field = new Set();
  const unread = await pool(ordered, async (t) => {
    try { for (const id of parseProfileIds(await fetchPage(tournamentUrl(t)))) field.add(id); }
    catch { summary.errors++; }
  }, deadline - 8_000, clock);
  const nextOffset = tournaments.length ? (offset + ordered.length - unread.length) % tournaments.length : 0;
  summary.fieldPlayers = field.size;
  for (const id of field) {
    if (!known.has(id) && !fresh.some((r) => r.id === id) && !pending.has(id)) pending.set(id, { attempts: 0, source: "tournament" });
  }

  // 3. Read each new player's profile once, as time allows; the rest wait an hour.
  const done = new Set();
  await pool([...pending.keys()], async (id) => {
    const p = pending.get(id);
    try {
      const row = rowFromProfile(id, await fetchPage(profileUrl(id)), p.source);
      if (row) { fresh.push({ ...row, ...(p.seasons ? { seasons: p.seasons } : {}) }); done.add(id); return; }
    } catch { /* unreachable or gone: try again next hour */ }
    summary.errors++;
    if (++p.attempts >= PROFILE_ATTEMPTS) {
      done.add(id);
      // Found by name in the search box: keep what the search gave us.
      if (p.name) fresh.push({ id, name: p.name, seasons: p.seasons || null, source: p.source });
    }
  }, deadline, clock);
  for (const id of done) pending.delete(id);

  await db.upsertTourPlayers(fresh.filter((r) => PLAYER_ID.test(r.id)));
  await db.setTourState("hourly", { pending: Object.fromEntries(pending), offset: nextOffset, at: new Date(clock()).toISOString() });
  summary.newPlayers = fresh.length;
  summary.pending = pending.size;
  // Nothing readable at all (site down or redesigned) is a failed run.
  const ok = summary.tournaments > 0 || fresh.length > 0 || summary.errors === 0;
  await db.logTourRun({ job: "hourly", ok, summary });
  return summary;
}

/* ----------------------------------------------------------------- nightly */

export async function runNightly({ db, fetchPage = fetchTourPage, clock = Date.now, budgetMs = RUN_BUDGET_MS } = {}) {
  const deadline = clock() + budgetMs;
  const today = easternDate(clock());
  let state = (await db.getTourState("nightly")) || {};
  if (state.date !== today) {
    state = { date: today, queue: await db.listLinkedGolfers(), updated: 0, failed: 0, finished: false };
  }
  if (state.finished) return { skipped: true };

  // One standings read per run serves every golfer.
  let standings;
  try { standings = parseStandings(await fetchPage(standingsUrl())); } catch { standings = undefined; }

  const left = await pool(state.queue, async ({ golferId, tourPlayerId }) => {
    try {
      const ok = await syncFromTour(golferStore(db, golferId), tourPlayerId, {
        now: clock(), fetchPage, force: true, standings,
      });
      if (ok) state.updated++; else state.failed++;
    } catch (err) {
      console.error("nightly sync", golferId, err?.message);
      state.failed++;
    }
  }, deadline, clock);
  state.queue = left;
  state.finished = left.length === 0;
  await db.setTourState("nightly", state);
  const summary = { updated: state.updated, failed: state.failed, remaining: left.length, finished: state.finished };
  await db.logTourRun({ job: "nightly", ok: state.failed === 0 || state.updated > 0, summary });
  return summary;
}

/* ------------------------------------------------------------------- sweep */

const AB = "abcdefghijklmnopqrstuvwxyz";
const EXTEND = AB + " ";
const SEARCH_LIMIT = 8;
const fold = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

export async function runSweep({ db, fetchPage = fetchTourPage, clock = Date.now, budgetMs = RUN_BUDGET_MS } = {}) {
  const deadline = clock() + budgetMs;
  const today = easternDate(clock());
  let state = (await db.getTourState("sweep")) || {};
  if (state.date !== today) {
    const queue = [];
    for (const a of AB) for (const b of AB) queue.push(a + b);
    state = { date: today, queue, searches: 0, found: 0, errors: 0, finished: false };
  }
  if (state.finished) return { skipped: true };

  const { ids: known, names } = await knownPlayers(db);
  // A full search (8 results) is narrowed one letter at a time, but only into
  // text that is part of some known name: an unknown player still turns up in
  // any search that holds them and comes back with room to spare.
  const blob = names.map(fold).join("\n");
  const hourly = (await db.getTourState("hourly")) || {};
  const pending = { ...(hourly.pending || {}) };
  const queue = [...state.queue];
  let failures = 0;

  const workers = Array.from({ length: 3 }, async () => {
    while (queue.length && clock() < deadline && failures < 20) {
      const q = queue.shift();
      let results = null;
      try { results = parsePlayerSearch(await fetchPage(playerSearchUrl(q))); } catch { results = null; }
      state.searches++;
      if (!results) { failures++; state.errors++; queue.push(q); continue; }
      for (const p of results) {
        if (known.has(p.id) || pending[p.id]) continue;
        // Saved by name now; the hourly job reads the profile for hometown and class.
        pending[p.id] = { attempts: 0, source: "search", name: p.name, seasons: p.seasons };
        state.found++;
      }
      if (results.length >= SEARCH_LIMIT) {
        for (const c of EXTEND) if (blob.includes(q + c)) queue.push(q + c);
      }
    }
  });
  await Promise.all(workers);

  state.queue = queue;
  state.finished = queue.length === 0;
  await db.setTourState("sweep", state);
  if (Object.keys(pending).length !== Object.keys(hourly.pending || {}).length) {
    await db.setTourState("hourly", { ...hourly, pending });
  }
  const summary = { searches: state.searches, found: state.found, remaining: queue.length, errors: state.errors, finished: state.finished };
  await db.logTourRun({ job: "sweep", ok: failures < 20, summary });
  return summary;
}
