/**
 * data/favorites.js — the colleges a family starred in College Best Fit.
 *
 * Signed-in families: saved to their account (/api/fit-favorites), so the
 * list follows them to any device. It is private to the owner.
 * The example and the sign-up preview have no account: the list stays in
 * this browser (localStorage) under its own key.
 *
 * Both stores share one shape: load() -> string[] (newest first), save(ids).
 */
import { ownerFetch } from "./account.js";

/** A list kept in this browser only. */
export function browserFavorites(scope) {
  const key = `dg.favorites.${scope}`;
  return {
    async load() {
      try { const ids = JSON.parse(localStorage.getItem(key)); return Array.isArray(ids) ? ids : []; }
      catch { return []; }
    },
    async save(ids) {
      try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* storage blocked */ }
      return true;
    },
  };
}

/** A signed-in family's list, saved to their account. */
export function accountFavorites(slug) {
  const send = (method, body) => ownerFetch(slug, "/api/fit-favorites", { method, body });
  return {
    async load() {
      try {
        const res = await send("GET");
        const body = res.ok ? await res.json() : null;
        return Array.isArray(body?.ids) ? body.ids : [];
      } catch { return []; }
    },
    async save(ids) {
      try { return (await send("PUT", { ids })).ok; } catch { return false; }
    },
  };
}
