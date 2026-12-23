/**
 * data/account.js — a real parent account, signed in on this app.
 *
 * Made by the sign-up survey and stored in Supabase; signing in (or the
 * confirmation-email link) puts { slug, session } here. Kept in
 * sessionStorage like everything else sign-in related on this site: closing
 * the tab signs you out.
 *
 * The dashboard and College Best Fit read the golfer from the same public
 * API the golfer page uses -- /api/golfer for the generated portfolio,
 * /api/personal for the parent's own edits -- so what the dashboard scores is
 * exactly what coaches see on the page. No second copy is kept here.
 */
import { normalizeLive } from "./live.js";

const KEY = "dg.account";

/** { slug, session } or null. */
export function loadAccount() {
  try {
    const a = JSON.parse(sessionStorage.getItem(KEY));
    return a && typeof a.slug === "string" ? a : null;
  } catch {
    return null;
  }
}

export function saveAccount(slug, session) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ slug, session })); } catch { /* private mode */ }
}

/** Sign out here AND on the golfer page (they share this tab's storage). */
export function clearAccount() {
  const a = loadAccount();
  try {
    sessionStorage.removeItem(KEY);
    if (a) {
      sessionStorage.removeItem(`dg_session:${a.slug}`);
      sessionStorage.removeItem(`dg_role:${a.slug}`);
    }
  } catch { /* nothing stored */ }
}

/**
 * A request to one of the account's own /api endpoints, signed in. The access
 * token lasts an hour; when the server says it has expired, trade the
 * refresh token for a new one and try once more.
 */
export async function ownerFetch(slug, url, { method = "GET", body, retry = true } = {}) {
  const account = loadAccount();
  const res = await fetch(url, {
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
    if (fresh) { saveAccount(account.slug, fresh); return ownerFetch(slug, url, { method, body, retry: false }); }
  }
  return res;
}

const num = (v) => {
  const n = Number(String(v ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/**
 * The golfer behind an account, in the shape the dashboard and fit engine
 * read (the same shape signup.js's mockGolfer builds from survey answers).
 * Null when the page cannot be read.
 */
/**
 * The numbers a golfer page publishes in golf.stats, in the fit engine's
 * shape. Only what the page actually has: a missing or "N/A" rank is left
 * out, so a caller's fallback stands.
 */
export function pageStats(stats = {}) {
  const out = {
    nationalRank: num(stats["Overall JGS Rank"]),
    tugrRank: num(stats["TUGR Rank"]),
    dripRank: num(stats["Drip Golf Rank"]),
    cgaRank: num(stats["CGA Rank"]),
    scoringAvg: num(stats["Scoring Average"]),
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined));
}

/**
 * The example golfer's live numbers, read from his real page the same way a
 * signed-in family's are. {} when the page can't be read: the snapshot stands.
 */
export async function fetchPageStats(slug) {
  try {
    const res = await fetch("/api/golfer", { headers: { "X-Golfer": slug }, cache: "no-store" });
    const page = res.ok ? await res.json() : null;
    return pageStats(page?.portfolio?.golf?.stats);
  } catch {
    return {};
  }
}

export async function fetchAccountGolfer(slug) {
  const get = (path) =>
    fetch(path, { headers: { "X-Golfer": slug }, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  const [page, personal] = await Promise.all([get("/api/golfer"), get("/api/personal")]);
  if (!page) return null;

  const p = page.portfolio || {};
  const stats = p.golf?.stats || {};
  return {
    id: slug,
    slug,
    gender: p.team === "women" ? "women" : "men",
    ...pageStats(stats),
    // The parent's edits win over the generated defaults, as on the page.
    ...normalizeLive({ name: page.name, ...(p.personal || {}), ...(personal || {}) }),
  };
}
