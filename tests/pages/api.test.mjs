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
// Sign-ups are paused in js/signups.js; these tests make accounts, so unpause the server.
process.env.SIGNUPS_FROZEN = "false";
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

// ---- Scheduled Drip Golf Tour jobs (fake tour site: no network) ----
import { runHourly, runNightly, runSweep, easternDate } from "../../netlify/functions/_lib/tour-jobs.mjs";
import tourPlayers from "../../netlify/functions/tour-players.mjs";

const profileHtml = (name, bio, jgs = 4000, tugr = 3000) => `
  <h1 class="player-profile__name">${name}</h1>
  <div class="player-profile__bio">${bio}</div>
  <div class="player-profile__rankorg"><img alt="Junior Golf Scoreboard" />
    <span class="player-profile__rankorg-rank">Overall Rank: <strong>${jgs}</strong></span></div>
  <div class="player-profile__rankorg"><img alt="The Universal Golf Rankings" />
    <span class="player-profile__rankorg-rank">Overall Rank: <strong>${tugr}</strong></span></div>`;
const standingsHtml = (rows) => `
  <div class="standings__division js-standings-divpanel"><span class="standings__division-name">High School Boys</span>
    <table><tbody>${rows.map((r) => `<tr class="standings__row"><td class="standings__td standings__td--rank">${r.rank}</td>
      <td><a class="standings__name" href="/profile/${r.id}/x">${r.name}</a></td>
      <td class="standings__td standings__td--hometown">${r.town}</td><td class="standings__td standings__td--grad">${r.grad}</td>
      <td data-label="Scoring Average">${r.avg}</td></tr>`).join("")}</tbody></table></div>`;

/** A fake tour: URL -> page, with a log of what was asked for. */
const tourSite = (routes) => {
  const asked = [];
  return {
    asked,
    fetchPage: async (url) => {
      asked.push(url);
      for (const [pattern, reply] of routes) {
        const m = url.match(pattern);
        if (m) { const out = typeof reply === "function" ? reply(m) : reply; if (out instanceof Error) throw out; return out; }
      }
      throw new Error(`404 from ${url}`);
    },
  };
};

test("hourly: new players come from tournament fields and standings; known ones are skipped", async () => {
  await ready;
  let flaky = true;
  const site = tourSite([
    [/\/schedule$/, `<a href="/tournament/1">A</a><a href="/tournament/2/x">B</a>`],
    [/\/tournament\/1$/, `<a href="/profile/357557/grayson-dodge">known</a><a href="/profile/900001/new">new</a>`],
    [/\/tournament\/2$/, `<a href="/profile/900002/flaky">flaky</a>`],
    [/\/standings$/, standingsHtml([{ id: "900003", name: "Nova Field", rank: "T4", town: "Cary, NC", grad: "2030", avg: "74.25" }])],
    [/\/profile\/900001\b/, profileHtml("Ada New", "Apex, NC &#xB7; Class of 2031 &#xB7; Age 12")],
    [/\/profile\/900002\b/, () => (flaky ? "<p>redesigned</p>" : profileHtml("Bo Later", "4235 Some Dr, Charlotte, NC &#xB7; Class of 2029"))],
  ]);
  const first = await runHourly({ db, fetchPage: site.fetchPage });
  assert.equal(first.tournaments, 2);
  assert.equal(first.newPlayers, 2);
  assert.equal(first.pending, 1, "an unreadable profile waits for the next hour");
  assert.ok(!site.asked.some((u) => u.includes("/profile/357557")), "a known player's profile is never fetched");
  const saved = Object.fromEntries((await db.listTourPlayers()).map((p) => [p.id, p]));
  assert.deepEqual(
    { name: saved["900001"].name, hometown: saved["900001"].hometown, class_year: saved["900001"].class_year, source: saved["900001"].source },
    { name: "Ada New", hometown: "Apex, NC", class_year: "2031", source: "tournament" });
  assert.equal(saved["900003"].hometown, "Cary, NC");

  flaky = false;
  const second = await runHourly({ db, fetchPage: site.fetchPage });
  assert.equal(second.pending, 0);
  const bo = (await db.listTourPlayers()).find((p) => p.id === "900002");
  assert.equal(bo.name, "Bo Later");
  assert.equal(bo.hometown, null, "an address is never saved as a hometown");
  assert.ok((await db.listTourRuns()).filter((r) => r.job === "hourly").every((r) => r.ok));

  // The sign-up search reads them.
  const api = await call(tourPlayers, "tour-players");
  assert.ok(api.body.players.some((r) => r[0] === "900001" && r[1] === "Ada New" && r[3] === "Apex, NC"));
});

test("hourly: a tour site that is down writes nothing and logs a failed run", async () => {
  await ready;
  const before = (await db.listTourPlayers()).length;
  const down = tourSite([]); // every page 404s
  await runHourly({ db, fetchPage: down.fetchPage });
  assert.equal((await db.listTourPlayers()).length, before);
  const last = (await db.listTourRuns()).at(-1);
  assert.equal(last.job, "hourly");
  assert.equal(last.ok, false);
});

test("nightly: every linked page gets fresh ranks and scoring average, once a night", async () => {
  await ready;
  const avaPage = await db.getGolferBySlug("ava-reed");
  await db.setDoc(avaPage.id, "golf-scoring", { tourPlayerId: "700001" });
  await db.setDoc(avaPage.id, "tour-sync", { playerId: "700001", at: new Date().toISOString() }); // synced today already
  const site = tourSite([
    [/\/standings$/, standingsHtml([{ id: "700001", name: "Ava Reed", rank: "3", town: "Austin, TX", grad: "2029", avg: "72.4" }])],
    [/\/profile\/700001\b/, profileHtml("Ava Reed", "Austin, TX &#xB7; Class of 2029 &#xB7; Age 15", 640, 512)],
    [/\/profile\/\d+/, profileHtml("Someone", "Raleigh, NC &#xB7; Class of 2030 &#xB7; Age 14")],
  ]);
  let t = Date.parse("2026-12-15T08:15:00Z");
  const run = await runNightly({ db, fetchPage: site.fetchPage, clock: () => t });
  assert.equal(run.finished, true);
  assert.equal(run.remaining, 0);
  const stats = (await db.getDoc(avaPage.id, "portfolio")).golf.stats;
  assert.equal(stats["Overall JGS Rank"], "640", "refreshed even though the page synced today");
  assert.equal(stats["TUGR Rank"], "512");
  assert.equal(stats["Drip Golf Rank"], "3");
  assert.equal(stats["Scoring Average"], "72.40");
  const profiles = site.asked.filter((u) => u.includes("/profile/")).length;
  assert.equal(site.asked.filter((u) => u.endsWith("/standings")).length, 1, "one standings read for every golfer");

  t += 5 * 60_000; // the 3:20 run: tonight's work is done
  assert.deepEqual(await runNightly({ db, fetchPage: site.fetchPage, clock: () => t }), { skipped: true });
  assert.equal(site.asked.filter((u) => u.includes("/profile/")).length, profiles);

  t += 24 * 3600_000; // tomorrow night starts over
  assert.equal((await runNightly({ db, fetchPage: site.fetchPage, clock: () => t })).finished, true);
  assert.equal(easternDate(Date.parse("2026-12-15T08:15:00Z")), "2026-12-15");
});

test("nightly: the night's work spans several short runs when there is a lot of it", async () => {
  await ready;
  await db.setTourState("nightly", null);
  for (let i = 0; i < 10; i++) {
    const g = await db.createGolfer({ ownerId: "nightly-owner", slug: `nightly-${i}`, name: `Nightly ${i}` });
    await db.setDoc(g.id, "golf-scoring", { tourPlayerId: String(800000 + i) });
  }
  let t = Date.parse("2026-12-20T08:15:00Z");
  const slow = tourSite([[/./, async () => { t += 1000; return "<p></p>"; }]]); // every page takes "a second"
  const linked = (await db.listLinkedGolfers()).length;
  assert.ok(linked >= 1);
  const first = await runNightly({ db, fetchPage: slow.fetchPage, clock: () => t, budgetMs: 1500 });
  assert.ok(linked >= 10);
  assert.equal(first.finished, false);
  assert.ok(first.remaining > 0);
  let guard = 0;
  let res = first;
  while (!res.finished && guard++ < 50) res = await runNightly({ db, fetchPage: slow.fetchPage, clock: () => t, budgetMs: 1500 });
  assert.equal(res.finished, true, "the window's later runs finish the queue");
});

test("weekly sweep: searches the players page and hands new names to the hourly job", async () => {
  await ready;
  const world = [
    { id: "990001", name: "Qqx Uno", seasons: "2027" },
    { id: "990002", name: "Qqx Dos", seasons: "2027" },
    { id: "357557", name: "Grayson Dodge", seasons: "2027" }, // already known
  ];
  const search = tourSite([[/handler=Suggest&q=([^&]*)/, (m) => {
    const q = decodeURIComponent(m[1]).toLowerCase();
    return JSON.stringify(world.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8)
      .map((p) => ({ name: p.name, seasons: p.seasons, href: `/profile/${p.id}/x` })));
  }]]);
  let t = Date.parse("2026-12-21T06:00:00Z"); // Monday 1 AM Eastern
  const res = await runSweep({ db, fetchPage: search.fetchPage, clock: () => t });
  assert.equal(res.finished, true);
  assert.ok(res.searches >= 676);
  assert.equal(res.found, 2);
  const pending = (await db.getTourState("hourly")).pending;
  assert.equal(pending["990001"].name, "Qqx Uno");
  assert.equal(pending["357557"], undefined);
  assert.deepEqual(await runSweep({ db, fetchPage: search.fetchPage, clock: () => t + 600_000 }), { skipped: true });

  // The next hourly run reads their profiles and saves them.
  const site = tourSite([
    [/\/schedule$/, ""], [/\/standings$/, ""],
    [/\/profile\/990001\b/, profileHtml("Qqx Uno", "Durham, NC &#xB7; Class of 2032 &#xB7; Age 10")],
    [/\/profile\/990002\b/, profileHtml("Qqx Dos", "Durham, NC &#xB7; Class of 2033 &#xB7; Age 9")],
  ]);
  await runHourly({ db, fetchPage: site.fetchPage });
  const uno = (await db.listTourPlayers()).find((p) => p.id === "990001");
  assert.deepEqual([uno.name, uno.hometown, uno.seasons, uno.source], ["Qqx Uno", "Durham, NC", "2027", "search"]);
});

// ---- College Best Fit favorites ----
import fitFavorites, { cleanFavorites } from "../../netlify/functions/fit-favorites.mjs";

test("favorites: the owner saves and reads their list; nobody else can see or change it", async () => {
  await ready;
  const own = { golfer: "ava-reed", token: ava.session.access_token };
  assert.deepEqual((await call(fitFavorites, "fit-favorites", own)).body, { ids: [] });
  const put = await call(fitFavorites, "fit-favorites", { ...own, method: "PUT", body: { ids: ["stanford", "naia-keiser", "stanford"] } });
  assert.equal(put.status, 200);
  assert.deepEqual(put.body.ids, ["stanford", "naia-keiser"], "duplicates dropped, order kept");
  assert.deepEqual((await call(fitFavorites, "fit-favorites", own)).body.ids, ["stanford", "naia-keiser"]);

  assert.equal((await call(fitFavorites, "fit-favorites", { golfer: "ava-reed" })).status, 401, "private: a visitor can't read it");
  assert.equal((await call(fitFavorites, "fit-favorites", { golfer: "ava-reed", token: luke.session.access_token })).status, 401,
    "another family can't read it");
  assert.equal((await call(fitFavorites, "fit-favorites", { golfer: "ava-reed", token: luke.session.access_token,
    method: "PUT", body: { ids: [] } })).status, 401);

  assert.equal((await call(fitFavorites, "fit-favorites", { ...own, method: "PUT", body: { ids: ["<script>"] } })).status, 400);
  assert.ok(cleanFavorites(Array.from({ length: 201 }, (_, i) => `c-${i}`)).error, "the list has a sensible cap");
  assert.ok(cleanFavorites("stanford").error);
});

// ---- Saving a certain tour match, so the rank refresh reaches the page ----
import { autoLinkTour } from "../../netlify/functions/_lib/tour-sync.mjs";

test("a page with no tour link gets one saved when the match is certain", async () => {
  const noDb = { listTourPlayers: async () => [] };
  const store = memStore({ "personal-overrides": { name: "Grayson Dodge", hometown: "Durham, NC", class_year: "Class of 2029" } });
  assert.equal(await autoLinkTour(store, noDb), "357557");
  assert.deepEqual(store.docs["golf-scoring"], { tourPlayerId: "357557", autoLinked: true });
  // Hand-typed scoring stats are kept alongside the new link.
  const typed = memStore({ "personal-overrides": { name: "Grayson Dodge", class_year: "Class of 2029" }, "golf-scoring": { manual: { Pars: "10" } } });
  assert.equal(await autoLinkTour(typed, noDb), "357557");
  assert.deepEqual(typed.docs["golf-scoring"].manual, { Pars: "10" });
});

test("auto-linking never overrides the owner, and never guesses", async () => {
  const noDb = { listTourPlayers: async () => [] };
  // The owner removed a link: leave it off.
  const off = memStore({ "personal-overrides": { name: "Grayson Dodge", class_year: "Class of 2029" }, "golf-scoring": { tourOff: true } });
  assert.equal(await autoLinkTour(off, noDb), null);
  assert.equal(off.docs["golf-scoring"].tourPlayerId, undefined);
  // An existing link is kept as is.
  const linked = memStore({ "golf-scoring": { tourPlayerId: "123" } });
  assert.equal(await autoLinkTour(linked, noDb), "123");
  // Two tour players share the name and nothing tells them apart: no link.
  const twins = memStore({ "personal-overrides": { name: "Alisa Davidova", hometown: "Roanoke, VA" } });
  assert.equal(await autoLinkTour(twins, noDb), null);
  // The class year tells them apart: linked.
  const one = memStore({ "personal-overrides": { name: "Alisa Davidova", hometown: "Roanoke, VA", class_year: "Class of 2027" } });
  assert.equal(await autoLinkTour(one, noDb), "98757");
  // A disagreeing hometown is not a match.
  const wrongTown = memStore({ "personal-overrides": { name: "Grayson Dodge", hometown: "Tampa, FL", class_year: "Class of 2029" } });
  assert.equal(await autoLinkTour(wrongTown, noDb), null);
});

test("no match is checked again at most once a day; players found by the jobs count", async () => {
  let asked = 0;
  const db = { listTourPlayers: async () => { asked++; return [{ id: "910001", name: "Zed Newplayer", seasons: "2027", hometown: "Cary, NC", class_year: "2030" }]; } };
  const store = memStore({ "personal-overrides": { name: "Nobody Atall", class_year: "Class of 2030" } });
  const t0 = Date.parse("2026-12-15T12:00:00Z");
  assert.equal(await autoLinkTour(store, db, { now: t0 }), null);
  assert.equal(await autoLinkTour(store, db, { now: t0 + 3600_000 }), null);
  assert.equal(asked, 1, "not re-checked within the day");
  const newcomer = memStore({ "personal-overrides": { name: "Zed Newplayer", hometown: "Cary, NC" } });
  assert.equal(await autoLinkTour(newcomer, db), "910001");
});
