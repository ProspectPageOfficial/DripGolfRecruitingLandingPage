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
import { loadAccount, saveAccount } from "./account.js";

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
  // The access token lasts an hour; trade the refresh token for a new one
  // when the server says it has expired, then try once more.
  const send = async (method, body, retry = true) => {
    const account = loadAccount();
    const res = await fetch("/api/fit-favorites", {
      method,
      headers: {
        "X-Golfer": slug,
        "Content-Type": "application/json",
        ...(account?.session?.access_token ? { Authorization: `Bearer ${account.session.access_token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (res.status === 401 && retry && account?.session?.refresh_token) {
      const r = await fetch("/api/login", {
        method: "POST",
        headers: { "X-Golfer": slug, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: account.session.refresh_token }),
      }).catch(() => null);
      const fresh = r?.ok ? (await r.json().catch(() => null))?.session : null;
      if (fresh) { saveAccount(account.slug, fresh); return send(method, body, false); }
    }
    return res;
  };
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
