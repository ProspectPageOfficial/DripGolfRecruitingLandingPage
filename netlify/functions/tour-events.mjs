/**
 * Scheduled: every 10 minutes from 4:05 to 4:45 AM Eastern (09:05-09:45 UTC),
 * after the Drip Golf rank refresh. The first run builds the night's task
 * list; the rest work through it.
 * What it does: reads the junior tours' schedules for "Build your schedule"
 * (_lib/event-jobs.mjs). /api/events serves the result.
 *
 * Off switch: TOUR_SYNC=off in Netlify's environment variables, same as the
 * Drip Golf jobs. Each run is logged in the tour_runs table as job "events".
 */
import { getDb } from "./_lib/db.mjs";
import { runEvents } from "./_lib/event-jobs.mjs";

export default async () => {
  if (process.env.TOUR_SYNC === "off") return new Response("off");
  let db;
  try {
    db = await getDb();
    const summary = await runEvents({ db });
    console.log("tour-events", JSON.stringify(summary));
  } catch (err) {
    console.error("tour-events failed:", err);
    await db?.logTourRun({ job: "events", ok: false, summary: { error: String(err?.message || err).slice(0, 300) } }).catch(() => {});
  }
  return new Response("ok");
};

export const config = { schedule: "5-45/10 9 * * *" };
