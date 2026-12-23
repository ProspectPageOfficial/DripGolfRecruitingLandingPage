/**
 * /api/events — the upcoming tournaments "Build your schedule" lists.
 *
 * GET -> { updatedAt, tours: { ajga: { count, ok, at }, ... }, events: [...] }
 *
 * Public: every event is on its tour's own public schedule. The list is made
 * each night by tour-events.mjs (_lib/event-jobs.mjs); before the first night
 * it is empty and the page says the schedules are on their way. Past events
 * are dropped here too, so a night the job did not run never shows one.
 *
 * Netlify's CDN holds the answer for 10 minutes (an hour is plenty once testing is done).
 */
import { getDb } from "./_lib/db.mjs";
import { easternDate } from "./_lib/tour-jobs.mjs";
import { upcomingOnly, TOURS } from "../../js/data/event-sources.js";

/** Tours the site reads; events saved for a tour since dropped are not served. */
const READ = new Set(TOURS.filter((t) => t.source).map((t) => t.id));

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=0, must-revalidate",
      ...(status === 200 && { "Netlify-CDN-Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" }),
    },
  });

export default async () => {
  try {
    const db = await getDb();
    const saved = (await db.getTourState("events")) || {};
    return json({
      updatedAt: saved.updatedAt || null,
      tours: Object.fromEntries(Object.entries(saved.tours || {}).filter(([id]) => READ.has(id))),
      events: upcomingOnly((saved.events || []).filter((e) => READ.has(e.tour)), easternDate()),
    });
  } catch (err) {
    console.error("events:", err?.message);
    return json({ updatedAt: null, tours: {}, events: [] }, 502);
  }
};

export const config = { path: "/api/events" };
