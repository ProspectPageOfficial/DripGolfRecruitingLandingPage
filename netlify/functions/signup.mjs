/**
 * /api/signup — create an account AND the golfer's page in one step.
 *
 * GET  -> { open }   whether sign-ups are switched on (the survey asks first)
 * POST { email, password, firstName, lastName, guardian: true, ...survey answers }
 *   -> 201 { slug, path, session, needsEmailConfirm }
 *
 * Field names are the recruiting app's sign-up survey names (classYear,
 * school, sat, address...) so its "Create account" step can post its answers
 * straight here. They are mapped onto the page's Personal Bio fields and run
 * through the same whitelist /api/personal uses.
 *
 * CLOSED unless SIGNUPS_ENABLED=true. Until payment is wired in, an open
 * endpoint would let anyone mint public pages on your domain. When Stripe
 * lands, this is called from the payment webhook instead, and the flag goes.
 */
import { getDb } from "./_lib/db.mjs";
import { json, preflight, readJson } from "./_lib/http.mjs";
import { SLUG_RE } from "./_lib/tenant.mjs";
import { normalize as normalizePersonal } from "./personal.mjs";
import { EMPTY_PORTFOLIO } from "./golfer.mjs";
import { cleanTourId, BLOB_KEY as SCORING_KEY } from "./golf-scoring.mjs";
import { cleanRank } from "./golf-stats.mjs";
import { TERMS_VERSION, CONSENT_TEXT } from "../../js/legal-version.js";

/** Survey field -> Personal Bio field, where the names differ. */
const RENAME = {
  classYear: "class_year",
  school: "currently_attending",
  sat: "test_scores",
};

/** "Mary-Kate", "O'Neil" -> "mary-kate-oneil" */
export function baseSlug(first, last) {
  const part = (s) =>
    String(s || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-");
  return [part(first), part(last)].filter(Boolean).join("-").slice(0, 50).replace(/-+$/, "") || "golfer";
}

/** First free slug: ava-reed, ava-reed-2, ava-reed-3... */
export async function freeSlug(db, base) {
  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    if (SLUG_RE.test(slug) && !(await db.slugTaken(slug))) return slug;
  }
  throw new Error("No free address for this name");
}

/** New accounts allowed per internet address per hour (see bot protection). */
export const SIGNUPS_PER_IP = 5;
const SIGNUP_WINDOW_MS = 60 * 60 * 1000;

/** The visitor's IP: Netlify's header first, then the usual proxy header. */
function clientIp(req) {
  const ip = req.headers.get("x-nf-client-connection-ip")
    || (req.headers.get("x-forwarded-for") || "").split(",")[0];
  return ip.trim() || null;
}

import { signupsFrozen } from "../../js/signups.js";

export default async function handler(req) {
  if (req.method === "OPTIONS") return preflight();
  const frozen = signupsFrozen(process.env);
  if (req.method === "GET") return json(200, { open: !frozen && process.env.SIGNUPS_ENABLED === "true" });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  if (process.env.SIGNUPS_ENABLED !== "true") {
    return json(403, { error: "Sign-ups are not open yet." });
  }
  // Paused for now (js/signups.js): sign-in still works.
  if (frozen) return json(403, { error: "New accounts are paused right now. Existing families can still sign in." });

  const body = (await readJson(req)) || {};
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const firstName = String(body.firstName || "").trim();
  const lastName = String(body.lastName || "").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) return json(400, { error: "Enter a valid email address." });
  if (password.length < 8) return json(400, { error: "Password must be at least 8 characters." });
  if (!firstName || !lastName) return json(400, { error: "First and last name are required." });
  // Children's privacy: accounts belong to an adult parent or guardian, never
  // the golfer (see the Terms and Privacy Policy, js/views/legal.js).
  if (body.guardian !== true && body.guardian !== "on") {
    return json(400, { error: "Please confirm you are the golfer's parent or legal guardian." });
  }

  // ---- Bot protection --------------------------------------------------
  // 1. The form's hidden "website" field is invisible to people; a script
  //    that fills every box fills it too. Refuse without saying why.
  if (String(body.website ?? "").trim()) {
    return json(400, { error: "We couldn't create this account. Please try again." });
  }
  const db = await getDb();
  // 2. At most SIGNUPS_PER_IP new accounts per internet address per hour,
  //    counted from the agreement records each sign-up saves. A family signing
  //    up two kids is fine; a script making hundreds of public pages is not.
  //    If the count can't be read (e.g. the table isn't set up yet), allow it.
  const ip = clientIp(req);
  if (ip) {
    try {
      const since = new Date(Date.now() - SIGNUP_WINDOW_MS).toISOString();
      if ((await db.countAgreementsSince(ip, since)) >= SIGNUPS_PER_IP) {
        return json(429, { error: "Too many sign-ups from this connection. Please wait an hour and try again." });
      }
    } catch (err) {
      console.error("signup: could not check the sign-up limit", err);
    }
  }

  const name = `${firstName} ${lastName}`;

  const account = await db.signUp(email, password);
  if (account.error) return json(400, { error: account.error });

  // Proof of agreement: who agreed, when, to which version, in what words,
  // from where. A failure here is logged rather than blocking the sign-up,
  // because the account already exists and the parent could not retry.
  try {
    await db.recordAgreement({
      userId: account.user.id,
      email,
      termsVersion: TERMS_VERSION,
      statement: CONSENT_TEXT,
      ip,
      userAgent: (req.headers.get("user-agent") || "").slice(0, 500) || null,
    });
  } catch (err) {
    console.error("signup: could not save the terms agreement for", account.user.id, err);
  }

  // Two sign-ups racing for "ava-reed" both see it free; the database's
  // unique constraint lets one win, and the loser takes the next number.
  let golfer;
  for (let attempt = 0; !golfer; attempt++) {
    const slug = await freeSlug(db, baseSlug(firstName, lastName));
    try {
      golfer = await db.createGolfer({ ownerId: account.user.id, slug, name });
    } catch (err) {
      if (attempt >= 2) throw err;
    }
  }

  const fields = { name };
  for (const [k, v] of Object.entries(body)) fields[RENAME[k] || k] = v;
  const personal = normalizePersonal(fields);
  await db.setDoc(golfer.id, "personal-overrides", personal);

  const stats = {};
  if (body.nationalRank) stats["Overall JGS Rank"] = String(body.nationalRank);
  if (body.scoringAvg) stats["Scoring Average"] = String(body.scoringAvg);
  // Both come from the golfer's Drip Golf Tour lookup, when they picked themselves.
  for (const [field, key] of [["TUGR Rank", "tugrRank"], ["Drip Golf Rank", "dripRank"]]) {
    const r = cleanRank(body[key]);
    if (r.value && r.value !== "N/A") stats[field] = r.value;
  }
  await db.setDoc(golfer.id, "portfolio", {
    ...EMPTY_PORTFOLIO,
    // Men's or women's golf: which coach the dashboard shows for each school.
    team: body.gender === "women" ? "women" : "men",
    personal: { name, class_year: personal.class_year || "", hometown: personal.hometown || "" },
    golf: { ...EMPTY_PORTFOLIO.golf, stats },
  });

  // Picked themselves in the Drip Golf Tour lookup: link that profile so the
  // page's scoring stats come straight from the tour.
  const tour = cleanTourId(body.tourPlayerId);
  if (tour.value) await db.setDoc(golfer.id, SCORING_KEY, { tourPlayerId: tour.value });

  return json(201, {
    slug: golfer.slug,
    path: `/${golfer.slug}`,
    session: account.session,
    needsEmailConfirm: !account.session,
  });
}

export const config = { path: "/api/signup" };
