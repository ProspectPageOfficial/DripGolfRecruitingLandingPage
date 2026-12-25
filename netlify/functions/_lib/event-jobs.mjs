/**
 * The nightly tournament-schedule job behind "Build your schedule"
 * (netlify/functions/tour-events.mjs, 4:05-4:45 AM Eastern).
 *
 * Reads every tour in js/data/event-sources.js that has a `source`:
 *
 *   dgt     dripgolftour.com/schedule (one page)
 *   ajga    ajga.org/schedule/<year>, this year and next, page by page
 *   apjgt   apjgt.com/tournaments, page by page (took over from HJGT in 2027)
 *   tjgt    the Shotstat site: rows in its schedule page
 *   fjt     the FSGA's Florida Junior Tour list, this year and next
 *   tjgt
 *   uskids  every U.S. Kids Golf local tour listed on the season pages,
 *           then each tour's own page
 *
 * The night's work is a task queue in tour_state ("events-run"), so it can
 * span several short runs inside Netlify's 30-second limit, like the Drip
 * Golf jobs (_lib/tour-jobs.mjs). When the queue is empty the merged schedule
 * is saved as tour_state "events", which /api/events serves.
 *
 * A tour whose pages could not all be read keeps last night's events for
 * what was missed (new ones win by id), so a site being down never empties
 * its schedule. Every run is logged in tour_runs as job "events".
 *
 * Only fixed tour URLs are fetched; a U.S. Kids tour page must be on that
 * site's own host.
 */
import {
  SHOTSTAT, shotstatJsonUrl, shotstatPageUrl, ajgaScheduleUrl, DGT_SCHEDULE, USKIDS_ORIGIN, USKIDS_INDEXES,
  parseDripSchedule, parseAjgaSchedule, ajgaPageKey, parseShotstatJson, parseShotstatHtml,
  parseUsKidsIndex, parseUsKidsTour, upcomingOnly,
  apjgtPageUrl, parseApjgtPage, apjgtTotal, fjtScheduleUrl, parseFjtSchedule,
} from "../../../js/data/event-sources.js";
import { page as fetchTourPage } from "../drip-golf.mjs";
import { RUN_BUDGET_MS, easternDate } from "./tour-jobs.mjs";

const CONCURRENCY = 4;
const MAX_AJGA_PAGES = 40;
const MAX_USKIDS_TOURS = 400;
const SOURCES = ["dgt", "ajga", "apjgt", "tjgt", "fjt", "uskids"];
/** Bump when the readers change: a night already read starts over with the new code. */
const RUN_VERSION = 3;
const MAX_APJGT_PAGES = 12;

/** The first tasks of a night. */
export function nightTasks(today) {
  const year = Number(today.slice(0, 4));
  return [
    { kind: "dgt" },
    { kind: "ajga", year, n: 1 }, { kind: "ajga", year: year + 1, n: 1 },
    { kind: "apjgt", n: 1 },
    { kind: "shotstat", tour: "tjgt" },
    { kind: "fjt", year }, { kind: "fjt", year: year + 1 },
    ...USKIDS_INDEXES.map((url) => ({ kind: "uskids-index", url })),
  ];
}

const tourOf = (task) => (task.kind === "shotstat" ? task.tour : task.kind.split("-")[0]);

/** Run one task: { events, more: [tasks] }. Throws when the page can't be read. */
async function runTask(task, { fetchPage, today, known }) {
  if (task.kind === "dgt") return { events: parseDripSchedule(await fetchPage(DGT_SCHEDULE)) };

  if (task.kind === "ajga") {
    const html = await fetchPage(ajgaScheduleUrl(task.year, task.key, task.n));
    const events = parseAjgaSchedule(html);
    // The paging key is the same on every page; a page that leaves out its
    // "Load More" link keeps the last one. Stop on a page with no rows, or
    // one that only repeats events already read (paging ignored).
    const key = ajgaPageKey(html) || task.key || "";
    const rows = (html.match(/<tr class="ScheduleRow"/g) || []).length;
    const fresh = events.filter((e) => !known.has(e.id));
    const more = rows && key && task.n < MAX_AJGA_PAGES && (fresh.length || !events.length) ? [{ ...task, key, n: task.n + 1 }] : [];
    return { events: fresh, more };
  }

  if (task.kind === "apjgt") {
    const html = await fetchPage(apjgtPageUrl(task.n));
    const events = parseApjgtPage(html);
    const fresh = events.filter((e) => !known.has(e.id));
    const total = apjgtTotal(html);
    const more = fresh.length && task.n < MAX_APJGT_PAGES && (!total || known.size + fresh.length < total)
      ? [{ kind: "apjgt", n: task.n + 1 }] : [];
    return { events: fresh, more };
  }

  if (task.kind === "fjt") return { events: parseFjtSchedule(await fetchPage(fjtScheduleUrl(task.year)), task.year, today) };

  if (task.kind === "shotstat") {
    const site = SHOTSTAT[task.tour];
    if (site.tourId) {
      const body = JSON.parse(await fetchPage(shotstatJsonUrl(site)));
      return { events: parseShotstatJson(body, task.tour, site.origin) };
    }
    return { events: parseShotstatHtml(await fetchPage(shotstatPageUrl(site)), task.tour, site.origin, today) };
  }

  if (task.kind === "uskids-index") {
    const tours = parseUsKidsIndex(await fetchPage(task.url))
      .filter((t) => new URL(t.url).origin === USKIDS_ORIGIN)
      .map((t) => ({ kind: "uskids-tour", ...t }));
    return { events: [], more: tours };
  }

  if (task.kind === "uskids-tour") {
    if (new URL(task.url).origin !== USKIDS_ORIGIN) return { events: [] };
    return { events: parseUsKidsTour(await fetchPage(task.url), task) };
  }
  return { events: [] };
}

export async function runEvents({ db, fetchPage = fetchTourPage, clock = Date.now, budgetMs = RUN_BUDGET_MS } = {}) {
  const deadline = clock() + budgetMs;
  const today = easternDate(clock());
  let run = (await db.getTourState("events-run")) || {};
  if (run.date !== today || run.v !== RUN_VERSION) {
    run = { v: RUN_VERSION, date: today, queue: nightTasks(today), seen: [], found: {}, failed: {}, pages: {}, errors: {}, finished: false };
  }
  if (run.finished) return { skipped: true };

  const seen = new Set(run.seen);
  const summary = { tasks: 0, errors: 0 };
  const work = async () => {
    while (run.queue.length && clock() < deadline) {
      const task = run.queue.shift();
      const key = task.kind === "uskids-tour" ? `uskids:${task.id}` : JSON.stringify(task);
      if (seen.has(key)) continue;
      // A U.S. Kids tour appears on several season pages: read it once.
      if (task.kind === "uskids-tour") {
        if (seen.size >= MAX_USKIDS_TOURS) continue;
        seen.add(key);
      }
      const tour = tourOf(task);
      try {
        const known = new Set((run.found[tour] || []).map((e) => e.id));
        const { events, more = [] } = await runTask(task, { fetchPage, today, known });
        (run.found[tour] ||= []).push(...events);
        run.queue.push(...more);
        run.pages[tour] = (run.pages[tour] || 0) + 1;
      } catch (err) {
        run.failed[tour] = true;
        // The first few errors per tour, so tour_runs shows why a tour failed.
        const list = (run.errors[tour] ||= []);
        if (list.length < 3) list.push(String(err?.message || err).slice(0, 160));
        summary.errors++;
      }
      summary.tasks++;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, work));
  run.seen = [...seen];

  if (run.queue.length) {
    await db.setTourState("events-run", run);
    summary.left = run.queue.length;
    await db.logTourRun({ job: "events", ok: true, summary });
    return summary;
  }

  // The night is done: merge with last night's copy and save.
  const prev = (await db.getTourState("events")) || {};
  const prevByTour = {};
  for (const e of prev.events || []) (prevByTour[e.tour] ||= []).push(e);
  const tours = {};
  const events = [];
  for (const tour of SOURCES) {
    const fresh = run.found[tour] || [];
    let list = fresh;
    if (run.failed[tour] || !fresh.length) {
      // Missed pages (or an empty read): keep last night's events, newest wins.
      const byId = new Map((prevByTour[tour] || []).map((e) => [e.id, e]));
      for (const e of fresh) byId.set(e.id, e);
      list = [...byId.values()];
    }
    list = upcomingOnly(list, today);
    events.push(...list);
    tours[tour] = {
      count: list.length, read: fresh.length, pages: run.pages[tour] || 0,
      ok: !run.failed[tour] && fresh.length > 0,
      at: fresh.length ? new Date(clock()).toISOString() : prev.tours?.[tour]?.at || null,
      ...(run.errors[tour]?.length && { errors: run.errors[tour] }),
    };
  }
  await db.setTourState("events", { updatedAt: new Date(clock()).toISOString(), tours, events: upcomingOnly(events, today) });
  await db.setTourState("events-run", { v: RUN_VERSION, date: today, finished: true });
  summary.events = events.length;
  summary.tours = Object.fromEntries(Object.entries(tours).map(([k, v]) => [k, v.errors ? `${v.count} (${v.errors[0]})` : v.count]));
  const ok = Object.values(tours).some((t) => t.ok);
  await db.logTourRun({ job: "events", ok, summary });
  return summary;
}
