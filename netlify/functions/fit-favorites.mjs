/**
 * /api/fit-favorites — the colleges a family starred in College Best Fit.
 *
 * GET → owner only. { ids: ["stanford", "ncaa-674", ...] }, newest first.
 * PUT → owner only. Body { ids: [...] } replaces the list.
 *
 * Private on purpose: it is the family's own target list, not part of the
 * public page coaches see. Ids are college ids from js/data/colleges.js; the
 * view drops any id that is no longer in the database.
 *
 * Storage: one JSON document per golfer (golfer_docs, key "fit-favorites").
 */
import { tenant } from "./_lib/tenant.mjs";
import { json, preflight, readJson } from "./_lib/http.mjs";

export const BLOB_KEY = "fit-favorites";
export const MAX_FAVORITES = 200;
const ID_RE = /^[a-z0-9][a-z0-9-]{0,79}$/;

/** A clean, de-duplicated list of college ids, or { error }. */
export function cleanFavorites(input) {
  if (!Array.isArray(input)) return { error: "ids must be a list" };
  const ids = [...new Set(input.map((x) => String(x ?? "").trim()))].filter(Boolean);
  if (ids.some((id) => !ID_RE.test(id))) return { error: "Not a college id" };
  if (ids.length > MAX_FAVORITES) return { error: `At most ${MAX_FAVORITES} favorites` };
  return { ids };
}

export default async function handler(req) {
  if (req.method === "OPTIONS") return preflight();
  const t = await tenant(req);
  if (t.error) return t.error;
  if (!(await t.isOwner())) return json(401, { error: "Unauthorized" });

  if (req.method === "GET") {
    const saved = await t.store.get(BLOB_KEY);
    return json(200, { ids: Array.isArray(saved?.ids) ? saved.ids : [] });
  }
  if (req.method === "PUT") {
    const body = await readJson(req);
    const { ids, error } = cleanFavorites(body?.ids);
    if (error) return json(400, { error });
    await t.store.setJSON(BLOB_KEY, { ids, updatedAt: new Date().toISOString() });
    return json(200, { ids });
  }
  return json(405, { error: "Method not allowed" });
}

export const config = { path: "/api/fit-favorites" };
