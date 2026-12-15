/**
 * /api/golf-stats — the owner's own rankings: CGA and Drip Golf.
 *
 * GET  → public. The owner's saved values, e.g. { "CGA Rank": "N/A" }.
 * PUT  → owner only. Body: either key. A value is a rank number
 *        ("#1,234" is cleaned to "1234"), "N/A", or "" to drop the owner's
 *        value and fall back to the imported one.
 *
 * JGS and TUGR ranks are NOT editable (LOCKED_FIELDS): they come only from
 * the golfer's Drip Golf Tour profile (sign-up and _lib/tour-sync.mjs), so a
 * family cannot type in a better number. A PUT naming one is refused, and
 * /api/golfer ignores any value saved before the lock.
 *
 * /api/golfer layers these over the portfolio's golf.stats, so the page,
 * the resume PDF and the dashboard all follow an edit here.
 *
 * Storage: one JSON document per golfer in Supabase (golfer_docs table,
 * key "golf-stats"), reached through _lib/tenant.mjs.
 *
 * Owner auth: a Supabase access token in `Authorization: Bearer <token>`,
 * whose user must own this golfer. Same check in every function.
 */
import { tenant } from "./_lib/tenant.mjs";
import { json, preflight, readJson } from "./_lib/http.mjs";

export const BLOB_KEY = "golf-stats";

/** The page's own labels, so the values drop straight into golf.stats. */
export const RANK_FIELDS = Object.freeze(["CGA Rank", "Drip Golf Rank"]);

/** Read from the Drip Golf Tour only; families cannot set these. */
export const LOCKED_FIELDS = Object.freeze(["Overall JGS Rank", "TUGR Rank"]);

/** An owner's saved rankings with the tour-only ones taken out. */
export const ownerRanks = (saved) =>
  Object.fromEntries(Object.entries(saved && typeof saved === "object" ? saved : {})
    .filter(([k]) => RANK_FIELDS.includes(k)));

/**
 * "#1,234" -> "1234"; "n/a" -> "N/A"; "" -> null (clear). Anything else is
 * an error: a rank is a whole number, and College Best Fit does arithmetic
 * on the JGS one.
 */
export function cleanRank(input) {
  const s = String(input ?? "").trim();
  if (!s) return { value: null };
  if (/^n\/?a$/i.test(s)) return { value: "N/A" };
  const digits = s.replace(/^#/, "").replace(/[,\s]/g, "");
  if (!/^\d{1,6}$/.test(digits) || Number(digits) < 1) return { error: "Ranks must be a whole number (like 850), N/A, or left blank." };
  return { value: String(Number(digits)) };
}

export default async function handler(req) {
  if (req.method === "OPTIONS") return preflight();

  const t = await tenant(req);
  if (t.error) return t.error;
  const { store } = t;

  if (req.method === "GET") {
    return json(200, ownerRanks(await store.get(BLOB_KEY)));
  }

  if (req.method === "PUT") {
    if (!(await t.isOwner())) return json(401, { error: "Unauthorized" });
    const body = await readJson(req);
    if (!body || typeof body !== "object") return json(400, { error: "Invalid JSON body" });

    const locked = LOCKED_FIELDS.filter((f) => f in body);
    if (locked.length) {
      return json(400, { error: `${locked.join(" and ")} come from your Drip Golf Tour profile and update automatically.` });
    }
    const next = ownerRanks(await store.get(BLOB_KEY));
    for (const field of RANK_FIELDS) {
      if (!(field in body)) continue;
      const { value, error } = cleanRank(body[field]);
      if (error) return json(400, { error: `${field}: ${error}` });
      if (value == null) delete next[field];
      else next[field] = value;
    }
    await store.setJSON(BLOB_KEY, next);
    return json(200, next);
  }

  return json(405, { error: "Method not allowed" });
}

export const config = { path: "/api/golf-stats" };
