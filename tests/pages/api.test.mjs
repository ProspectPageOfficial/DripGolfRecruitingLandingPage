/**
 * The functions, end to end, against the local file backend.
 *
 * The cases that matter most are the isolation ones: with many golfers on
 * one site, the bug that must never ship is "Ava's parent edits Luke's page"
 * or "Ava's data shows up on Luke's page".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { setDbForTests } from "../../netlify/functions/_lib/db.mjs";
import { devDb } from "../../netlify/functions/_lib/db-dev.mjs";
import signup, { baseSlug } from "../../netlify/functions/signup.mjs";
import login from "../../netlify/functions/login.mjs";
import golfer from "../../netlify/functions/golfer.mjs";
import myPage from "../../netlify/functions/my-page.mjs";
import golfStats, { cleanRank } from "../../netlify/functions/golf-stats.mjs";
import golfScoring, { cleanTourId, cleanScoring } from "../../netlify/functions/golf-scoring.mjs";
import passwordReset from "../../netlify/functions/password-reset.mjs";
import resume, { cleanResume } from "../../netlify/functions/resume.mjs";
import passwordUpdate from "../../netlify/functions/password-update.mjs";
import { readFileSync } from "node:fs";
import personal from "../../netlify/functions/personal.mjs";
import tournaments from "../../netlify/functions/tournaments.mjs";
import deleteAccount from "../../netlify/functions/delete-account.mjs";
import { portfolioFromHtml } from "../../tools/import-golfer.mjs";
import { TERMS_VERSION, CONSENT_TEXT } from "../../js/legal-version.js";

const DB_FILE = join(mkdtempSync(join(tmpdir(), "dgp-")), "db.json");
const db = devDb(DB_FILE);
/** Reset emails the dev backend "sent" (see db-dev.mjs sendPasswordReset). */
const outbox = () => JSON.parse(readFileSync(DB_FILE, "utf8")).outbox || [];
setDbForTests(db);
process.env.SIGNUPS_ENABLED = "true";
// No trips to the real Drip Golf Tour site from tests (see _lib/tour-sync.mjs).
process.env.TOUR_SYNC = "off";

const req = (fn, { method = "GET", golfer: slug, host = "pages.test", token, body } = {}) => {
  const headers = { "Content-Type": "application/json", host };
  if (slug) headers["X-Golfer"] = slug;
  if (token) headers.Authorization = `Bearer ${token}`;
  return new Request(`http://${host}/.netlify/functions/${fn}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
};
const call = async (handler, fn, opts) => {
  const res = await handler(req(fn, opts));
  return { status: res.status, body: await res.json().catch(() => null) };
};

// One shared setup that every test awaits. (A top-level before() hook is not
// reliably finished before the first test on Node 20.)
let ava; let luke;
const ready = (async () => {
  ava = (await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "ava@example.com", password: "ava-password-1", firstName: "Ava", lastName: "Reed",
    hometown: "Austin, TX", classYear: "Class of 2029", sat: "1400", nationalRank: "850",
  } })).body;
  luke = (await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "luke@example.com", password: "luke-password-1", firstName: "Luke", lastName: "Selzer",
  } })).body;
})();

test("sign-up creates a page at /<first>-<last> with the survey answers on it", async () => {
  await ready;
  assert.equal(ava.slug, "ava-reed");
  assert.ok(ava.session?.access_token, "dev backend signs the new owner straight in");
  const page = await call(golfer, "golfer", { golfer: "ava-reed" });
  assert.equal(page.status, 200);
  assert.equal(page.body.name, "Ava Reed");
  assert.equal(page.body.ownerConfirmed, true, "dev accounts count as confirmed");
  assert.equal(page.body.storage.maxUploadMB, 50, "the page is told the upload limit (Supabase free plan)");
  assert.equal(page.body.portfolio.golf.stats["Overall JGS Rank"], "850");
  assert.equal(page.body.portfolio.team, "men", "team is saved for the coach cards");
  const bio = await call(personal, "personal", { golfer: "ava-reed" });
  assert.equal(bio.body.hometown, "Austin, TX");
  assert.equal(bio.body.class_year, "Class of 2029", "survey classYear maps to class_year");
  assert.equal(bio.body.test_scores, "1400", "survey sat maps to test_scores");
});

test("sign-up saves a record of the parent agreeing to the terms", async () => {
  await ready;
  const records = await db.getAgreements(ava.session.user.id);
  assert.equal(records.length, 1);
  const [rec] = records;
  assert.equal(rec.email, "ava@example.com");
  assert.equal(rec.terms_version, TERMS_VERSION);
  assert.equal(rec.statement, CONSENT_TEXT, "the exact wording the parent checked");
  assert.ok(!Number.isNaN(Date.parse(rec.accepted_at)), "when they agreed");
});

test("a second golfer with the same name gets the next free address", async () => {
  await ready;
  const twin = await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "ava2@example.com", password: "ava-password-2", firstName: "Ava", lastName: "Reed" } });
  assert.equal(twin.status, 201);
  assert.equal(twin.body.slug, "ava-reed-2");
});

test("sign-up is refused without the parent/guardian confirmation", async () => {
  await ready;
  const res = await call(signup, "signup", { method: "POST", body: {
    email: "kid@example.com", password: "password-123", firstName: "Kid", lastName: "Golfer" } });
  assert.equal(res.status, 400);
  assert.match(res.body.error, /parent or legal guardian/);
});

test("slugs drop punctuation and accents", () => {
  assert.equal(baseSlug("Mary-Kate", "O'Neil"), "mary-kate-oneil");
  assert.equal(baseSlug("José", "Núñez"), "jose-nunez");
});

test("sign-ups are refused unless SIGNUPS_ENABLED=true", async () => {
  await ready;
  process.env.SIGNUPS_ENABLED = "false";
  try {
    const res = await call(signup, "signup", { method: "POST", body: {
      guardian: true, email: "x@example.com", password: "password-123", firstName: "X", lastName: "Y" } });
    assert.equal(res.status, 403);
  } finally {
    process.env.SIGNUPS_ENABLED = "true";
  }
});

test("an unknown address is a 404, not someone else's page", async () => {
  await ready;
  assert.equal((await call(golfer, "golfer", { golfer: "nobody-here" })).status, 404);
  assert.equal((await call(golfer, "golfer", { host: "unclaimed.test" })).status, 404);
});

test("a golfer's own domain serves their page without any slug", async () => {
  await ready;
  await db.createGolfer({ ownerId: "someone", slug: "sam-park", name: "Sam Park", domain: "sampark.test" });
  const res = await call(golfer, "golfer", { host: "www.SamPark.test" });
  assert.equal(res.status, 200);
  assert.equal(res.body.slug, "sam-park", "www. and capitals are ignored");
});

test("the owner can edit their own page", async () => {
  await ready;
  const res = await call(personal, "personal", { method: "PUT", golfer: "ava-reed",
    token: ava.session.access_token, body: { name: "Ava Reed", bio: "Hits it far." } });
  assert.equal(res.status, 200);
  assert.equal((await call(personal, "personal", { golfer: "ava-reed" })).body.bio, "Hits it far.");
});

test("nobody can edit a page without signing in", async () => {
  await ready;
  const res = await call(personal, "personal", { method: "PUT", golfer: "ava-reed", body: { bio: "hacked" } });
  assert.equal(res.status, 401);
});

test("one golfer's owner cannot edit another golfer's page", async () => {
  await ready;
  const res = await call(personal, "personal", { method: "PUT", golfer: "ava-reed",
    token: luke.session.access_token, body: { bio: "Luke's parent was here" } });
  assert.equal(res.status, 401);
  const add = await call(tournaments, "tournaments", { method: "POST", golfer: "ava-reed",
    token: luke.session.access_token, body: { name: "Fake Open" } });
  assert.equal(add.status, 401);
  assert.notEqual((await call(personal, "personal", { golfer: "ava-reed" })).body.bio, "Luke's parent was here");
});

test("a forged token is rejected", async () => {
  await ready;
  const res = await call(personal, "personal", { method: "PUT", golfer: "ava-reed", token: "not-a-real-token", body: { bio: "x" } });
  assert.equal(res.status, 401);
});

test("data stays on its own golfer's page", async () => {
  await ready;
  await call(tournaments, "tournaments", { method: "POST", golfer: "ava-reed",
    token: ava.session.access_token, body: { name: "Austin Junior Classic", year: "2026" } });
  const avas = (await call(tournaments, "tournaments", { golfer: "ava-reed" })).body.tournaments;
  const lukes = (await call(tournaments, "tournaments", { golfer: "luke-selzer" })).body.tournaments;
  assert.ok(avas.some((t) => t.name === "Austin Junior Classic"));
  assert.ok(!lukes.some((t) => t.name === "Austin Junior Classic"), "Ava's tournament leaked onto Luke's page");
});

test("signing in: wrong password 401, someone else's page 403, own page 200", async () => {
  await ready;
  const wrong = await call(login, "login", { method: "POST", golfer: "ava-reed",
    body: { email: "ava@example.com", password: "nope-nope-nope" } });
  assert.equal(wrong.status, 401);

  const otherPage = await call(login, "login", { method: "POST", golfer: "luke-selzer",
    body: { email: "ava@example.com", password: "ava-password-1" } });
  assert.equal(otherPage.status, 403);
  assert.equal(otherPage.body.session, undefined, "no session handed out for a page you don't own");

  const ok = await call(login, "login", { method: "POST", golfer: "ava-reed",
    body: { email: "AVA@example.com ", password: "ava-password-1" } });
  assert.equal(ok.status, 200);

  const refreshed = await call(login, "login", { method: "POST", golfer: "ava-reed",
    body: { refresh_token: ok.body.session.refresh_token } });
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.body.session.access_token, ok.body.session.access_token);
});

test("the import reads an old page's pasted-in results", () => {
  const html = `<script>\nconst PORTFOLIO_DATA = {\n  "seasons": { "2025": [{ "name": "X" }] },\n  "personal": { "name": "Y" },\n  "golf": {}\n};\n</script>`;
  const p = portfolioFromHtml(html);
  assert.equal(p.seasons["2025"][0].name, "X");
  assert.equal(p.personal.name, "Y");
});

test("signing in from the homepage finds the parent's own golfer page", async () => {
  await ready;
  const ok = await call(myPage, "my-page", { method: "POST", body: { email: "ava@example.com", password: "ava-password-1" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.slug, "ava-reed");
  assert.ok(ok.body.session.access_token);

  const wrong = await call(myPage, "my-page", { method: "POST", body: { email: "ava@example.com", password: "wrong-pass-1" } });
  assert.equal(wrong.status, 401);

  // The confirmation-email link: tokens in, same page out.
  const viaLink = await call(myPage, "my-page", { method: "POST", token: ok.body.session.access_token,
    body: { refresh_token: ok.body.session.refresh_token } });
  assert.equal(viaLink.status, 200);
  assert.equal(viaLink.body.slug, "ava-reed");

  const forged = await call(myPage, "my-page", { method: "POST", token: "forged", body: {} });
  assert.equal(forged.status, 401);
});

test("the survey can ask whether sign-ups are open", async () => {
  await ready;
  assert.equal((await call(signup, "signup")).body.open, true);
  process.env.SIGNUPS_ENABLED = "false";
  try { assert.equal((await call(signup, "signup")).body.open, false); }
  finally { process.env.SIGNUPS_ENABLED = "true"; }
});

test("an owner can edit their CGA and Drip Golf ranks, and every reader sees them", async () => {
  await ready;
  const put = await call(golfStats, "golf-stats", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { "CGA Rank": "n/a", "Drip Golf Rank": "#12" } });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body, { "CGA Rank": "N/A", "Drip Golf Rank": "12" });
  const page = await call(golfer, "golfer", { golfer: "ava-reed" });
  assert.equal(page.body.portfolio.golf.stats["CGA Rank"], "N/A");
  assert.equal(page.body.portfolio.golf.stats["Drip Golf Rank"], "12");

  // A blank box drops the owner's value.
  await call(golfStats, "golf-stats", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { "CGA Rank": "" } });
  const back = await call(golfer, "golfer", { golfer: "ava-reed" });
  assert.equal(back.body.portfolio.golf.stats["CGA Rank"], undefined);
  assert.equal(back.body.portfolio.golf.stats["Drip Golf Rank"], "12", "other ranks untouched");
});

test("JGS and TUGR ranks come from the tour only: families cannot set them", async () => {
  await ready;
  const put = await call(golfStats, "golf-stats", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { "Overall JGS Rank": "1", "TUGR Rank": "1" } });
  assert.equal(put.status, 400);
  assert.match(put.body.error, /Drip Golf Tour/);

  // A value saved before the lock is ignored everywhere.
  const before = await call(golfer, "golfer", { golfer: "ava-reed" });
  const signupRank = before.body.portfolio.golf.stats["Overall JGS Rank"];
  const avaPage = await db.getGolferBySlug("ava-reed");
  await db.setDoc(avaPage.id, "golf-stats", { "Overall JGS Rank": "1", "TUGR Rank": "1", "CGA Rank": "7" });
  const after = await call(golfer, "golfer", { golfer: "ava-reed" });
  assert.equal(after.body.portfolio.golf.stats["Overall JGS Rank"], signupRank, "old typed JGS rank ignored");
  assert.notEqual(after.body.portfolio.golf.stats["TUGR Rank"], "1", "old typed TUGR rank ignored");
  assert.equal(after.body.portfolio.golf.stats["CGA Rank"], "7");
  const get = await call(golfStats, "golf-stats", { golfer: "ava-reed" });
  assert.deepEqual(get.body, { "CGA Rank": "7" });
});

test("rankings are owner-only and must be real numbers", async () => {
  await ready;
  const anon = await call(golfStats, "golf-stats", { method: "PUT", golfer: "ava-reed", body: { "TUGR Rank": "1" } });
  assert.equal(anon.status, 401);
  const other = await call(golfStats, "golf-stats", { method: "PUT", golfer: "ava-reed", token: luke.session.access_token,
    body: { "TUGR Rank": "1" } });
  assert.equal(other.status, 401, "another family cannot set Ava's ranks");
  const bad = await call(golfStats, "golf-stats", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { "Drip Golf Rank": "top 10" } });
  assert.equal(bad.status, 400);
  assert.deepEqual(cleanRank(" 0 "), { error: cleanRank("x").error });
  assert.deepEqual(cleanRank("12,080"), { value: "12080" });
});

test("every inline script on the golfer page parses", async () => {
  // A single broken character in golfer.html takes every golfer's page down,
  // and none of the API tests above would notice. Parse (not run) each
  // inline <script> so a syntax error fails here instead of in production.
  const { readFileSync } = await import("node:fs");
  const html = readFileSync(new URL("../../golfer.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length >= 3, "expected the page's inline scripts");
  scripts.forEach((code, i) => {
    assert.doesNotThrow(() => new Function(code), `inline script #${i + 1} has a syntax error`);
  });
});

test("deleting an account needs the password and removes the page and its data", async () => {
  await ready;
  const made = (await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "gone@example.com", password: "gone-password-1", firstName: "Gone", lastName: "Soon" } })).body;
  await call(personal, "personal", { method: "PUT", golfer: made.slug, token: made.session.access_token, body: { hometown: "Reno, NV" } });

  const { id: golferId } = await db.getGolferBySlug(made.slug);
  const wrong = await call(deleteAccount, "delete-account", { method: "POST", body: { email: "gone@example.com", password: "nope" } });
  assert.equal(wrong.status, 401);
  assert.equal((await call(golfer, "golfer", { golfer: made.slug })).status, 200, "a wrong password deletes nothing");

  const ok = await call(deleteAccount, "delete-account", { method: "POST", body: { email: "gone@example.com", password: "gone-password-1" } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.deleted, [made.slug]);
  assert.equal((await call(golfer, "golfer", { golfer: made.slug })).status, 404, "the page is gone");
  assert.equal(await db.getDoc(golferId, "personal-overrides"), null, "its saved data is gone");
  assert.deepEqual(await db.getAgreements(made.session.user.id), [], "its agreement record is gone");
  const again = await call(myPage, "my-page", { method: "POST", body: { email: "gone@example.com", password: "gone-password-1" } });
  assert.equal(again.status, 401, "the account can no longer sign in");
  assert.equal((await call(golfer, "golfer", { golfer: "ava-reed" })).status, 200, "other families are untouched");
});

test("a street address is never accepted or shown, even one saved before", async () => {
  await ready;
  const { id } = await db.getGolferBySlug("luke-selzer");
  await db.setDoc(id, "personal-overrides", { hometown: "Charlotte, NC", home_address: "123 Fairway Dr" });
  const shown = await call(personal, "personal", { golfer: "luke-selzer" });
  assert.equal(shown.body.hometown, "Charlotte, NC");
  assert.equal("home_address" in shown.body, false, "an old saved address is hidden");
  const saved = await call(personal, "personal", { method: "PUT", golfer: "luke-selzer", token: luke.session.access_token,
    body: { hometown: "Charlotte, NC", home_address: "123 Fairway Dr" } });
  assert.equal(saved.status, 200);
  assert.equal((await db.getDoc(id, "personal-overrides")).home_address, undefined, "a new save drops it");
});

test("a non-member owner types in scoring stats and every reader sees them", async () => {
  await ready;
  const put = await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { manual: { "Par 3's": "3.25", "Par 4's": "4.3", Birdies: "12", Pars: "", Eagles: "0" } } });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.manual, { "Par 3's": "3.25", "Par 4's": "4.3", Eagles: "0", Birdies: "12" }, "blank boxes are dropped");
  const page = await call(golfer, "golfer", { golfer: "ava-reed" });
  assert.equal(page.body.portfolio.golf.scoring.Birdies, "12");
  assert.equal(page.body.portfolio.golf.tourPlayerId, null, "not linked to the tour");
  // Clearing every box removes the stats again.
  await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token, body: { manual: {} } });
  assert.deepEqual((await call(golfer, "golfer", { golfer: "ava-reed" })).body.portfolio.golf.scoring, {});
});

test("a member links their Drip Golf Tour profile by link or ID, and can unlink", async () => {
  await ready;
  const link = "https://www.dripgolftour.com/Public/PlayerProfile?PlayerID=256648&TourSeasonID=1178";
  const put = await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { tourPlayerId: link } });
  assert.equal(put.status, 200);
  assert.equal((await call(golfer, "golfer", { golfer: "ava-reed" })).body.portfolio.golf.tourPlayerId, "256648");
  await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token, body: { tourPlayerId: "" } });
  assert.equal((await call(golfer, "golfer", { golfer: "ava-reed" })).body.portfolio.golf.tourPlayerId, null);
});

test("removing a tour link keeps it off, and linking again turns it back on", async () => {
  await ready;
  const save = (body) => call(golfScoring, "golf-scoring", { method: "PUT", golfer: "luke-selzer", token: luke.session.access_token, body });
  const shown = async () => (await call(golfer, "golfer", { golfer: "luke-selzer" })).body.portfolio.golf;

  assert.equal((await shown()).tourOff, false);
  await save({ tourPlayerId: "", manual: {} });
  assert.equal((await shown()).tourOff, false, "saving with no link is not turning one off");
  await save({ tourPlayerId: "", tourOff: true });
  assert.equal((await shown()).tourOff, true, "removing an automatic link");
  await save({ tourPlayerId: "42" });
  assert.deepEqual([(await shown()).tourPlayerId, (await shown()).tourOff], ["42", false]);
  await save({ tourPlayerId: "" });
  assert.deepEqual([(await shown()).tourPlayerId, (await shown()).tourOff], [null, true], "removing a chosen link");
});

test("scoring stats are owner-only and must be real numbers", async () => {
  await ready;
  const anon = await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", body: { tourPlayerId: "1" } });
  assert.equal(anon.status, 401);
  const other = await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", token: luke.session.access_token,
    body: { manual: { Birdies: "99" } } });
  assert.equal(other.status, 401, "another golfer's owner cannot change them");
  const bad = await call(golfScoring, "golf-scoring", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token,
    body: { manual: { "Par 4's": "four" } } });
  assert.equal(bad.status, 400);
  assert.deepEqual(cleanTourId("dripgolftour.com/Public/PlayerProfile?PlayerID=42"), { value: "42" });
  assert.deepEqual(cleanTourId("https://www.dripgolftour.com/profile/288601/fenton-scott?season=2026-27"), { value: "288601" },
    "the tour's new-style profile links work too");
  assert.deepEqual(cleanTourId(""), { value: null });
  assert.ok(cleanTourId("https://example.com/me").error, "a link with no player ID is refused");
  assert.ok(cleanScoring({ Birdies: "1.5" }).error, "counts are whole numbers");
  assert.ok(cleanScoring({ "Par 3's": "0.5" }).error, "an average below 1 is not a per-hole average");
  assert.deepEqual(cleanScoring({ Pars: "1,204" }), { value: { Pars: "1204" } });
});

test("picking yourself in the Drip Golf lookup at sign-up links your tour profile", async () => {
  await ready;
  const tour = (await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "tour@example.com", password: "tour-password-1", firstName: "Tour", lastName: "Player",
    tourPlayerId: "256648" } })).body;
  assert.equal((await call(golfer, "golfer", { golfer: tour.slug })).body.portfolio.golf.tourPlayerId, "256648");
  const plain = (await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "plain@example.com", password: "plain-password-1", firstName: "Plain", lastName: "Player",
    tourPlayerId: "not-an-id" } })).body;
  assert.equal(plain.slug, "plain-player", "a bad tour ID never blocks sign-up");
  assert.equal((await call(golfer, "golfer", { golfer: plain.slug })).body.portfolio.golf.tourPlayerId, null);
});

test("Forgot password answers the same for known and unknown emails, and only emails the real one", async () => {
  await ready;
  const before = outbox().length;
  const known = await call(passwordReset, "password-reset", { method: "POST", body: { email: "AVA@example.com" } });
  const unknown = await call(passwordReset, "password-reset", { method: "POST", body: { email: "nobody@example.com" } });
  assert.equal(known.status, 200);
  assert.deepEqual(known.body, unknown.body, "can't tell from the reply whether an account exists");
  const sent = outbox().slice(before);
  assert.equal(sent.length, 1, "one email, to the account that exists");
  assert.equal(sent[0].to, "ava@example.com");
  assert.match(sent[0].link, /^http:\/\/pages\.test\/#access_token=.+&type=recovery$/, "the link comes back to the site's homepage");
  assert.equal((await call(passwordReset, "password-reset", { method: "POST", body: { email: "not-an-email" } })).status, 400);
});

test("a reset link sets a new password; the old one stops working", async () => {
  await ready;
  await call(passwordReset, "password-reset", { method: "POST", body: { email: "luke@example.com" } });
  const link = outbox().filter((m) => m.to === "luke@example.com").pop().link;
  const token = new URLSearchParams(link.split("#")[1]).get("access_token");

  const short = await call(passwordUpdate, "password-update", { method: "POST", token, body: { password: "short" } });
  assert.equal(short.status, 400);
  const forged = await call(passwordUpdate, "password-update", { method: "POST", token: "forged", body: { password: "brand-new-pass-1" } });
  assert.equal(forged.status, 401, "a made-up token can't change anyone's password");
  const none = await call(passwordUpdate, "password-update", { method: "POST", body: { password: "brand-new-pass-1" } });
  assert.equal(none.status, 401);

  const ok = await call(passwordUpdate, "password-update", { method: "POST", token, body: { password: "brand-new-pass-1" } });
  assert.equal(ok.status, 200);
  const signIn = (password) => call(login, "login", { method: "POST", golfer: "luke-selzer", body: { email: "luke@example.com", password } });
  assert.equal((await signIn("brand-new-pass-1")).status, 200, "new password works");
  assert.equal((await signIn("luke-password-1")).status, 401, "old password no longer works");
});

test("an owner's resume edits are saved, public to read, and only theirs to change", async () => {
  await ready;
  const edits = {
    achievements: ["  Won the club championship  ", "", "Top 10 at State"],
    upcoming: [],
    custom: { title: "Academics", lines: ["Honor roll", "National Honor Society"] },
    bio: "Competitive and coachable.",
    notASection: ["dropped"],
  };
  const put = await call(resume, "resume", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token, body: edits });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body, {
    achievements: ["Won the club championship", "Top 10 at State"],
    upcoming: [],
    custom: { title: "Academics", lines: ["Honor roll", "National Honor Society"] },
    bio: "Competitive and coachable.",
  }, "trimmed, blank lines dropped, unknown keys ignored; an empty list hides a section");
  assert.deepEqual((await call(resume, "resume", { golfer: "ava-reed" })).body, put.body, "visitors' downloads read it");

  const anon = await call(resume, "resume", { method: "PUT", golfer: "ava-reed", body: { bio: "hacked" } });
  assert.equal(anon.status, 401);
  const other = await call(resume, "resume", { method: "PUT", golfer: "ava-reed", token: luke.session.access_token, body: { bio: "hacked" } });
  assert.equal(other.status, 401, "another golfer's owner cannot change it");
  assert.deepEqual((await call(resume, "resume", { golfer: "luke-selzer" })).body, {}, "one golfer's edits never show on another's");

  await call(resume, "resume", { method: "PUT", golfer: "ava-reed", token: ava.session.access_token, body: {} });
  assert.deepEqual((await call(resume, "resume", { golfer: "ava-reed" })).body, {}, "saving nothing goes back to automatic");

  assert.equal(cleanResume({ recent: Array(50).fill("x") }).recent.length, 20, "at most 20 lines a section");
  assert.equal(cleanResume({ custom: { title: "No lines", lines: [] } }).custom, undefined, "a custom section needs lines");
});

// ---- Daily refresh of rankings and age from a linked Drip Golf Tour profile ----
import { syncFromTour, SYNC_EVERY_MS } from "../../netlify/functions/_lib/tour-sync.mjs";

const tourProfilePage = ({ age, jgs, tugr }) => `
  <div class="player-profile__bio">Charlotte, NC &#xB7; Class of 2031 &#xB7; Age ${age}</div>
  <div class="player-profile__rankorg"><img alt="Junior Golf Scoreboard" />
    <span class="player-profile__rankorg-rank">Overall Rank: <strong>${jgs}</strong></span></div>
  <div class="player-profile__rankorg"><img alt="The Universal Golf Rankings" />
    <span class="player-profile__rankorg-rank">Overall Rank: <strong>${tugr}</strong></span></div>`;
const tourStandingsPage = (id, rank) => `
  <div class="standings__division js-standings-divpanel"><span class="standings__division-name">Middle School Boys</span>
    <table><tbody><tr class="standings__row"><td class="standings__td standings__td--rank">${rank}</td>
      <td><a class="standings__name" href="/profile/${id}/x">Luke Selzer</a></td></tr></tbody></table></div>`;
const memStore = (docs = {}) => ({
  docs,
  get: async (k) => docs[k] ?? null,
  setJSON: async (k, v) => { docs[k] = v; },
});
const fakeTour = (pages) => {
  const calls = [];
  return { calls, fetchPage: async (url) => { calls.push(url); return url.includes("/profile/") ? pages.profile : pages.standings; } };
};

test("a linked page takes fresh JGS, TUGR and Drip Golf ranks and age from the tour", async () => {
  const store = memStore({
    portfolio: { golf: { stats: { "Overall JGS Rank": "10557", "Scoring Average": "79.2" } } },
    "personal-overrides": { name: "Luke Selzer", age: "13" },
  });
  const tour = fakeTour({ profile: tourProfilePage({ age: 13, jgs: 9800, tugr: 8100 }), standings: tourStandingsPage("555", "T28") });
  assert.equal(await syncFromTour(store, "555", { fetchPage: tour.fetchPage }), true);
  assert.deepEqual(store.docs.portfolio.golf.stats, {
    "Overall JGS Rank": "9800", "TUGR Rank": "8100", "Drip Golf Rank": "28", "Scoring Average": "79.2",
  });
  assert.equal(store.docs["personal-overrides"].age, "13");

  // Inside a day: no second trip to the tour.
  assert.equal(await syncFromTour(store, "555", { fetchPage: tour.fetchPage }), false);
  assert.equal(tour.calls.length, 2);

  // A day later, after a birthday: the age moves up because the parent never changed it.
  const later = fakeTour({ profile: tourProfilePage({ age: 14, jgs: 9500, tugr: 8000 }), standings: tourStandingsPage("555", "30") });
  await syncFromTour(store, "555", { fetchPage: later.fetchPage, now: Date.now() + SYNC_EVERY_MS + 1000 });
  assert.equal(store.docs["personal-overrides"].age, "14");
  assert.equal(store.docs.portfolio.golf.stats["Overall JGS Rank"], "9500");
});

test("the tour never overwrites an age the parent set, or blanks ranks it cannot read", async () => {
  const store = memStore({
    portfolio: { golf: { stats: { "Overall JGS Rank": "850" } } },
    "personal-overrides": { age: "15" },
    "tour-sync": { playerId: "777", at: new Date(0).toISOString(), age: 14 },
  });
  // The parent changed the age from the synced 14 to 15; the tour still says 14.
  const tour = fakeTour({ profile: tourProfilePage({ age: 14, jgs: 800, tugr: 400 }), standings: "<p>redesigned</p>" });
  await syncFromTour(store, "777", { fetchPage: tour.fetchPage });
  assert.equal(store.docs["personal-overrides"].age, "15", "the parent's own age stays");
  assert.equal(store.docs.portfolio.golf.stats["Overall JGS Rank"], "800");
  assert.equal(store.docs.portfolio.golf.stats["Drip Golf Rank"], undefined, "an unreadable standings page sets nothing");

  // A redesigned profile page: nothing is read, nothing is changed.
  const broken = fakeTour({ profile: "<p>redesigned</p>", standings: "<p>redesigned</p>" });
  await syncFromTour(store, "777", { fetchPage: broken.fetchPage, now: Date.now() + 2 * SYNC_EVERY_MS });
  assert.equal(store.docs.portfolio.golf.stats["Overall JGS Rank"], "800");
  assert.equal(store.docs["personal-overrides"].age, "15");
});

test("sign-up saves the TUGR and Drip Golf ranks from the tour lookup", async () => {
  await ready;
  const made = (await call(signup, "signup", { method: "POST", body: {
    guardian: true, email: "tour-ranks@example.com", password: "tour-password-1", firstName: "Tour", lastName: "Kid",
    nationalRank: "4321", tugrRank: "2100", dripRank: "12",
  } })).body;
  const page = await call(golfer, "golfer", { golfer: made.slug });
  const stats = page.body.portfolio.golf.stats;
  assert.equal(stats["Overall JGS Rank"], "4321");
  assert.equal(stats["TUGR Rank"], "2100");
  assert.equal(stats["Drip Golf Rank"], "12");
});

// ---- Bot protection on sign-up ----
import { SIGNUPS_PER_IP } from "../../netlify/functions/signup.mjs";

const signupFrom = (ip, n, extra = {}) => signup(new Request("http://pages.test/.netlify/functions/signup", {
  method: "POST",
  headers: { "Content-Type": "application/json", host: "pages.test", "x-nf-client-connection-ip": ip },
  body: JSON.stringify({ guardian: true, email: `bot${n}-${ip}@example.com`, password: "bot-password-1",
    firstName: "Bot", lastName: `Test${n}`, ...extra }),
}));

test("a sign-up that fills the hidden bot-trap field is refused", async () => {
  await ready;
  const res = await signupFrom("203.0.113.9", 0, { website: "http://spam.example" });
  assert.equal(res.status, 400);
  assert.equal(await db.getGolferBySlug("bot-test0"), null, "no page was made");
});

test("one internet address can make only a few accounts an hour", async () => {
  await ready;
  for (let n = 1; n <= SIGNUPS_PER_IP; n++) {
    assert.equal((await signupFrom("198.51.100.7", n)).status, 201, `sign-up ${n} should work`);
  }
  const blocked = await signupFrom("198.51.100.7", 99);
  assert.equal(blocked.status, 429);
  assert.equal((await signupFrom("198.51.100.8", 100)).status, 201, "another address is unaffected");
});
