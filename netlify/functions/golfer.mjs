/**
 * /api/golfer — who this page belongs to, plus their generated portfolio.
 *
 * GET → public. { id, slug, name, ownerConfirmed, portfolio, storage }
 *
 * `ownerConfirmed` lets the sign-up welcome screen drop its "confirm your
 * email" reminder once the parent has clicked the link (usually in another
 * tab). It reveals nothing beyond "this page's account is active".
 *
 * `portfolio` is what Luke's page used to carry inline as PORTFOLIO_DATA:
 * scraped seasons, personal defaults and golf stats. It is written by an
 * import (tools/import-golfer.mjs) or by sign-up; the owner's own edits live
 * in the other documents (personal-overrides, tournaments, ...) and are
 * layered on top by the page exactly as before.
 *
 * `storage` hands the page the PUBLIC Supabase URL + publishable key so it
 * can upload photos and swing videos straight to Storage. Both are public by
 * design; Storage policies decide who may write where (supabase/schema.sql).
 */
import { tenant } from "./_lib/tenant.mjs";
import { json, preflight } from "./_lib/http.mjs";
import { syncFromTour, autoLinkTour } from "./_lib/tour-sync.mjs";
import { ownerRanks } from "./golf-stats.mjs";

/** How long a page view waits for the daily tour refresh before going on without it. */
const SYNC_WAIT_MS = 4000;

export const EMPTY_PORTFOLIO = Object.freeze({
  seasons: {},
  personal: {},
  golf: { stats: {}, rankings: {}, scoring: {} },
});

export default async function handler(req) {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "GET") return json(405, { error: "Method not allowed" });

  const t = await tenant(req);
  if (t.error) return t.error;
  const { golfer, store } = t;

  // A page linked to a Drip Golf Tour profile refreshes its rankings and age
  // from the tour, at most once a day (_lib/tour-sync.mjs). A slow or broken
  // tour site never holds the page up or breaks it: it just shows what's saved.
  // A page with no link yet gets one when the golfer matches exactly one tour
  // player (autoLinkTour), so its ranks refresh too.
  if (process.env.TOUR_SYNC !== "off") {
    const tourId = await autoLinkTour(store, t.db).catch((err) => { console.error("tour auto-link:", err); return null; });
    if (tourId) {
      await Promise.race([
        syncFromTour(store, tourId).catch((err) => console.error("tour sync:", err)),
        new Promise((done) => setTimeout(done, SYNC_WAIT_MS)),
      ]);
    }
  }

  const [saved, ranks, scoring] = await Promise.all([
    store.get("portfolio"), store.get("golf-stats"), store.get("golf-scoring"),
  ]);
  const portfolio = { ...EMPTY_PORTFOLIO, ...(saved || {}) };
  // The owner's own CGA / Drip Golf ranks (/api/golf-stats) over the imported
  // ones. JGS and TUGR come from the tour only: ownerRanks() drops any value
  // a family saved before those were locked.
  portfolio.golf = { ...portfolio.golf, stats: { ...(portfolio.golf?.stats || {}), ...ownerRanks(ranks) } };
  // Scoring stats the owner typed in (/api/golf-scoring) over imported ones.
  // A linked Drip Golf Tour profile is read live by the page itself.
  portfolio.golf.scoring = { ...(portfolio.golf.scoring || {}), ...(scoring?.manual || {}) };
  portfolio.golf.tourPlayerId = scoring?.tourPlayerId || null;
  portfolio.golf.tourOff = !!scoring?.tourOff; // the owner removed the link: do not match one
  return json(200, {
    id: golfer.id,
    slug: golfer.slug,
    name: golfer.name,
    ownerConfirmed: await t.db.isConfirmed(golfer.owner_id),
    portfolio,
    storage: {
      url: process.env.SUPABASE_URL || null,
      key: process.env.SUPABASE_PUBLISHABLE_KEY || null,
      // Largest file Supabase Storage accepts, in MB. 50 on Supabase's free
      // plan; raise UPLOAD_MAX_MB in Netlify after upgrading the project.
      maxUploadMB: Number(process.env.UPLOAD_MAX_MB) || 50,
    },
  });
}

export const config = { path: "/api/golfer" };
