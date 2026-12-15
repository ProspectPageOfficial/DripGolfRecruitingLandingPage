/**
 * Scheduled: every hour at 20 past (Eastern and UTC alike).
 * What it does: see _lib/tour-jobs.mjs (runHourly).
 *
 * Off switch: set TOUR_SYNC=off in Netlify's environment variables; the next
 * run does nothing. Each run is logged in the tour_runs table.
 */
import { getDb } from "./_lib/db.mjs";
import { runHourly } from "./_lib/tour-jobs.mjs";

export default async () => {
  if (process.env.TOUR_SYNC === "off") return new Response("off");
  let db;
  try {
    db = await getDb();
    const summary = await runHourly({ db });
    console.log("tour-hourly", JSON.stringify(summary));
  } catch (err) {
    console.error("tour-hourly failed:", err);
    await db?.logTourRun({ job: "hourly", ok: false, summary: { error: String(err?.message || err).slice(0, 300) } }).catch(() => {});
  }
  return new Response("ok");
};

export const config = { schedule: "20 * * * *" };
