/**
 * /api/tour-players — every Drip Golf Tour player the scheduled jobs have
 * found (tour_players), for the sign-up name search. Public: the same names,
 * hometowns and class years the tour shows on its own players page.
 *
 * GET -> { players: [[id, name, seasons, hometown, classYear], ...] }, the
 *        compact rows js/data/dripgolf.js (directoryPlayers) reads. The
 *        shipped snapshot (js/data/dripgolf-directory.js) covers everyone
 *        found before the jobs started; this adds anyone newer.
 *
 * Netlify's CDN holds the answer for 10 minutes, so sign-ups never wait on
 * the database.
 */
import { getDb } from "./_lib/db.mjs";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=0, must-revalidate",
      ...(status === 200 && { "Netlify-CDN-Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600" }),
    },
  });

export default async () => {
  try {
    const db = await getDb();
    const rows = await db.listTourPlayers();
    return json({ players: rows.map((r) => [r.id, r.name, r.seasons || "", r.hometown || "", r.class_year || ""]) });
  } catch (err) {
    console.error("tour-players:", err?.message);
    return json({ players: [] }, 502);
  }
};

export const config = { path: "/api/tour-players" };
