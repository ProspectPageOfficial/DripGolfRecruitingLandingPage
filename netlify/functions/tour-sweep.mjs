/**
 * Scheduled: every 10 minutes (but not at 20 past), Monday 1:00-4:50 AM Eastern (06:00-09:50 UTC), working through the week's search queue.
 * What it does: see _lib/tour-jobs.mjs (runSweep).
 *
 * Off switch: set TOUR_SYNC=off in Netlify's environment variables; the next
 * run does nothing. Each run is logged in the tour_runs table.
 */
import { getDb } from "./_lib/db.mjs";
import { runSweep } from "./_lib/tour-jobs.mjs";

export default async () => {
  if (process.env.TOUR_SYNC === "off") return new Response("off");
  let db;
  try {
    db = await getDb();
    const summary = await runSweep({ db });
    console.log("tour-sweep", JSON.stringify(summary));
  } catch (err) {
    console.error("tour-sweep failed:", err);
    await db?.logTourRun({ job: "sweep", ok: false, summary: { error: String(err?.message || err).slice(0, 300) } }).catch(() => {});
  }
  return new Response("ok");
};

// Skips :20, when the hourly job runs: the two share the hourly job's pending list.
export const config = { schedule: "0,10,30,40,50 6-9 * * 1" };
