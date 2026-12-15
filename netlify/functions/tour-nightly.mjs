/**
 * Scheduled: every 5 minutes from 3:15 to 3:55 AM Eastern (08:15-08:55 UTC); the first run builds the night's queue, the rest work through it.
 * What it does: see _lib/tour-jobs.mjs (runNightly).
 *
 * Off switch: set TOUR_SYNC=off in Netlify's environment variables; the next
 * run does nothing. Each run is logged in the tour_runs table.
 */
import { getDb } from "./_lib/db.mjs";
import { runNightly } from "./_lib/tour-jobs.mjs";

export default async () => {
  if (process.env.TOUR_SYNC === "off") return new Response("off");
  let db;
  try {
    db = await getDb();
    const summary = await runNightly({ db });
    console.log("tour-nightly", JSON.stringify(summary));
  } catch (err) {
    console.error("tour-nightly failed:", err);
    await db?.logTourRun({ job: "nightly", ok: false, summary: { error: String(err?.message || err).slice(0, 300) } }).catch(() => {});
  }
  return new Response("ok");
};

export const config = { schedule: "15-55/5 8 * * *" };
