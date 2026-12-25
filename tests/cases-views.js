/**
 * tests/cases-views.js — view render smoke tests.
 *
 * These cases do not check what a view SAYS, only that it CAN say it. A
 * ReferenceError inside a template literal (the classic \"used a variable that
 * wasn't a parameter\") never trips a pure-maths test, but it will freeze the
 * app for a signed-in golfer -- exactly the failure mode that shipped once.
 *
 * The rule from now on: every top-level view export that is called from
 * main.js gets a render case here. If it takes props, hand it a shaped fixture
 * good enough to reach the end of the template.
 */
import { dashboardView } from "../js/views/dashboard.js";
import { fitView } from "../js/views/fit.js";
import { landing } from "../js/views/landing.js";
import { authView, forgotView, resetView } from "../js/views/auth.js";
import { RESET_KEY } from "../js/lib/mypage.js";
import { signupView, mockGolfer, mockPagePanel, mockBanner } from "../js/views/signup.js";
import { nav } from "../js/lib/shell.js";
import { SIGNUPS_FROZEN } from "../js/signups.js";
import { provenanceView } from "../js/views/provenance.js";
import { faqView } from "../js/views/faq.js";
import { termsView, privacyView } from "../js/views/legal.js";
import { normalizeDomain, isTaken, suggestDomains, freeSlug, setupTracker } from "../js/views/domain.js";
import { buildGolfer } from "../js/data/golfer.js";
import { rankSchools, pickHighlight } from "../js/lib/fit.js";
import { colleges } from "../js/data/colleges.js";

const luke = buildGolfer();

const withAcademics = {
  ...luke,
  gpa: 3.85,
  sat: 1450,
};

/** A view render is \"ok\" as long as it returns a non-empty string. */
const rendersFine = (assert, name, produce) => {
  const out = produce();
  assert.equal(typeof out, "string", `${name} must return a string`);
  assert.ok(out.length > 100, `${name} produced only ${out.length} chars`);
};

export const viewCases = [
  {
    name: "the live example keeps the visitor signed out and says it is an example",
    run: (assert) => {
      const bar = nav(null, { name: "Luke Thomas Selzer" }, "example", { example: true });
      assert.ok(bar.includes('href="#/login"'), "example nav must offer Sign in");
      assert.equal(bar.includes('href="#/signup"'), !SIGNUPS_FROZEN, "Create account shows only while sign-ups are open");
      assert.ok(!bar.includes("Sign out"), "example nav must not look signed in");
      assert.ok(landing().includes('href="#/example"'), "landing card links to the example");
    },
  },
  {
    name: "landing view renders",
    run: (assert) => rendersFine(assert, "landing", () => landing()),
  },
  {
    name: "FAQ view renders and is linked from the site menu",
    run: (assert) => {
      rendersFine(assert, "faqView", () => faqView());
      assert.ok(nav(null, null, "landing").includes('href="#/faq"'), "site menu has no FAQ link");
    },
  },
  {
    name: "terms and privacy pages render and put parents in charge of accounts",
    run: (assert) => {
      const terms = termsView();
      const privacy = privacyView();
      rendersFine(assert, "termsView", () => terms);
      rendersFine(assert, "privacyView", () => privacy);
      assert.ok(/parent or legal guardian/i.test(terms), "terms must say accounts are for parents/guardians");
      assert.ok(/under 13/i.test(privacy), "privacy policy must cover children under 13");
    },
  },
  {
    name: "sign-up requires the parent/guardian confirmation",
    run: (assert) => {
      const out = signupView();
      assert.ok(/name="guardian"[^>]*required|required[^>]*name="guardian"/.test(out.replace(/\s+/g, " ")) ||
        /type="checkbox" id="su-guardian" name="guardian" required/.test(out), "guardian checkbox missing or not required");
      assert.ok(out.includes('href="#/privacy"'), "sign-up should link the privacy policy");
    },
  },
  {
    name: "auth view renders",
    run: (assert) => rendersFine(assert, "authView", () => authView()),
  },
  {
    name: "sign-in page links to the sign-up survey only while sign-ups are open",
    run: (assert) => {
      assert.equal(authView().includes('href="#/signup"'), !SIGNUPS_FROZEN, "Create account link follows js/signups.js");
      assert.ok(authView().includes('id="auth-form"') || authView().includes("Sign in"), "sign-in stays");
      if (SIGNUPS_FROZEN) {
        for (const view of [nav(null, null, "home"), landing(), authView()]) {
          assert.ok(!view.includes('href="#/signup"'), "no way into sign-up while paused");
        }
      }
    },
  },
  {
    name: "sign-in page offers Forgot password, which asks for an email",
    run: (assert) => {
      assert.ok(authView().includes('href="#/forgot"'), "Forgot password link missing");
      rendersFine(assert, "forgotView", () => forgotView());
      assert.ok(forgotView().includes('id="forgot-form"') && forgotView().includes('type="email"'));
    },
  },
  {
    name: "the new-password page needs the token from a reset link",
    run: (assert) => {
      sessionStorage.removeItem(RESET_KEY);
      const without = resetView();
      rendersFine(assert, "resetView", () => without);
      assert.ok(!without.includes('id="reset-form"'), "no reset link: no password form");
      assert.ok(without.includes('href="#/forgot"'), "no reset link: offer a new one");
      sessionStorage.setItem(RESET_KEY, JSON.stringify({ access_token: "abc" }));
      try {
        const withToken = resetView();
        assert.ok(withToken.includes('id="reset-form"') && withToken.includes('autocomplete="new-password"'));
      } finally {
        sessionStorage.removeItem(RESET_KEY);
      }
    },
  },
  {
    name: "sign-up survey renders every Personal Bio question",
    run: (assert) => {
      const out = signupView();
      rendersFine(assert, "signupView", () => out);
      for (const name of ["email", "password", "firstName", "lastName", "hometown", "phone", "age",
        "height", "weight", "classYear", "school", "gpa", "sat", "bio", "instagram", "website"]) {
        assert.ok(out.includes(`name="${name}"`), `survey is missing ${name}`);
      }
    },
  },
  {
    name: "sign-up answers become a golfer the fit engine can score",
    run: (assert) => {
      const g = mockGolfer({ name: "Ava Reed", classYear: "Class of 2029", gender: "women",
        nationalRank: "850", gpa: "3.9 / 4.0", sat: "31" });
      assert.equal(g.name, "Ava Reed");
      assert.equal(g.class_year, "Class of 2029");
      assert.equal(g.nationalRank, 850);
      assert.equal(g.gender, "women");
      assert.equal(g.gpa, 3.9);
      assert.equal(g.sat, 1390, "ACT 31 should concord to SAT 1390, same as the live read");
    },
  },
  {
    name: "mock dashboard renders the survey answers instead of Luke's site",
    run: (assert) => {
      const answers = { name: "Ava Reed", hometown: "Austin, TX", classYear: "Class of 2029",
        gender: "women", nationalRank: "850", bio: "Plays <b>fast</b>." };
      const out = dashboardView(mockGolfer(answers), true, {
        pagePanel: mockPagePanel(answers), banner: mockBanner(answers), fitHref: "#/welcome/fit",
      });
      rendersFine(assert, "dashboardView(mock)", () => out);
      assert.ok(out.includes("Ava Reed") && out.includes("Austin, TX"), "answers missing");
      assert.ok(out.includes('href="#/welcome/fit"'), "Best Fit link should stay in the mock");
      assert.ok(!out.includes("<iframe"), "mock must not frame Luke's live site");
      assert.ok(!out.includes("<b>fast</b>"), "bio must be escaped");
    },
  },
  {
    name: "sign-up survey asks for a web address and a plan",
    run: (assert) => {
      const out = signupView();
      assert.ok(out.includes('name="domain"'), "web address step missing");
      assert.ok(out.includes('name="plan"'), "plan choice missing");
      assert.ok(!/card.?number|cvc/i.test(out), "the demo checkout must never ask for a card");
    },
  },
  {
    name: "web address helpers normalise, suggest only free names, and slug the free address",
    run: (assert) => {
      assert.equal(normalizeDomain("  https://www.AvaReed.com/page "), "avareed.com");
      assert.equal(normalizeDomain("avareed"), "avareed.com");
      assert.equal(freeSlug("Mary-Kate", "O'Neil"), "marykate-oneil");
      const picks = suggestDomains("Ava", "Reed", "Class of 2029");
      assert.ok(picks.length > 0, "no suggestions");
      assert.ok(picks.every((d) => !isTaken(d)), "suggested a taken domain");
      assert.ok(isTaken("johnsmith.com"), "common names should demo as taken");
    },
  },
  {
    name: "setup tracker prints the domain but never links it",
    run: (assert) => {
      const out = setupTracker({ firstName: "Ava", lastName: "Reed", domain: "avareedgolf.com", plan: "member" });
      assert.ok(out.includes("avareedgolf.com") && out.includes("dripgolfrecruiting.com/ava-reed"));
      assert.ok(!out.includes('href="http'), "a demo domain may belong to someone else; do not link it");
      const owned = setupTracker({ firstName: "Ava", lastName: "Reed", domain: "avareed.com", ownDomain: "on" });
      assert.ok(owned.includes("is-waiting") && !owned.includes("Domain bought"), "owned domains are connected, not bought");
    },
  },
  {
    name: "after a real sign-up the dashboard frames the live page, not the draft",
    run: (assert) => {
      const live = mockPagePanel({ name: "Dylan Daner", liveSlug: "dylan-daner" });
      assert.ok(live.includes('src="/dylan-daner?role=visitor"'), "live page should be framed");
      assert.ok(live.includes('href="/dylan-daner"'), "Open my page should link the page");
      assert.ok(!live.includes("Draft"), "a live page is not a draft");
      assert.ok(mockPagePanel({ name: "Demo Golfer" }).includes("Draft"), "demo sign-ups keep the draft preview");
    },
  },
  {
    name: "the confirm-your-email reminder shows only until the email is confirmed",
    run: (assert) => {
      const base = { name: "Dylan Daner", firstName: "Dylan", email: "d@example.com", liveSlug: "dylan-daner" };
      assert.ok(mockBanner({ ...base, needsEmailConfirm: true }).includes("One last step"), "reminder while pending");
      const done = mockBanner({ ...base, needsEmailConfirm: false });
      assert.ok(!done.includes("One last step") && !done.includes("live-banner"), "no reminder once confirmed");
      assert.ok(!done.includes("Demo preview"), "a real account never shows the demo banner");
    },
  },
  {
    name: "a signed-in parent gets their own nav: dashboard, fit, edit, sign out",
    run: (assert) => {
      const out = nav(null, { name: "Dylan Daner" }, "my", { account: "dylan-daner" });
      for (const href of ["#/my", "#/my/fit", "#/my/edit"]) assert.ok(out.includes(`href="${href}"`), `missing ${href}`);
      assert.ok(out.includes('data-action="account-signout"'), "missing sign out");
      assert.ok(!out.includes('href="#/login"'), "a signed-in parent should not see Sign in");
    },
  },
  {
    name: "provenance view renders",
    run: (assert) => rendersFine(assert, "provenanceView", () => provenanceView()),
  },
  {
    name: "dashboard renders for a scorable golfer without academics",
    run: (assert) => {
      // The exact shape that shipped a ReferenceError once -- collegePanel
      // referenced `profile` without receiving it, so the dashboard crashed
      // the instant a signed-in golfer landed on it.
      rendersFine(assert, "dashboardView(luke)", () => dashboardView(luke, true));
    },
  },
  {
    name: "dashboard renders for a golfer with full academics",
    run: (assert) => {
      rendersFine(assert, "dashboardView(withAcademics)",
        () => dashboardView(withAcademics, true));
    },
  },
  {
    name: "dashboard renders when the live read is offline",
    run: (assert) => {
      // The offline notice + no `Live` pill path -- separate branch from the
      // happy-path render.
      rendersFine(assert, "dashboardView(luke, false)",
        () => dashboardView(luke, false));
    },
  },
  {
    name: "dashboard renders for a golfer with no national rank",
    run: (assert) => {
      // isScorable() short-circuits to the empty state. Kept as a case so
      // that path is exercised on every run rather than only in production.
      const unranked = { ...luke, nationalRank: undefined };
      rendersFine(assert, "dashboardView(unranked)",
        () => dashboardView(unranked, true));
    },
  },
  {
    name: "fit view renders without academics",
    run: (assert) => rendersFine(assert, "fitView(luke)", () => fitView(luke, {})),
  },
  {
    name: "fit view renders with academics (versus stack shows GPA + SAT)",
    run: (assert) => {
      const out = fitView(withAcademics, {});
      assert.equal(typeof out, "string");
      assert.ok(out.length > 100);
      // The academic versus blocks must reach the DOM when the golfer AND the
      // top school both have the number -- their absence is what tipped off the
      // last regression. Generated schools publish no GPA, so that block is
      // expected only when the top pick is one of the hand-set rows.
      const top = pickHighlight(rankSchools(withAcademics, colleges)).school;
      assert.ok(out.includes("School avg SAT"), "SAT versus block missing");
      assert.equal(out.includes("School avg GPA"), Number.isFinite(top.avgGPA),
        "GPA versus block should show exactly when the school has a GPA on file");
    },
  },
  {
    name: "fit view labels the golfer's rank as 'Your JGS rank'",
    run: (assert) => {
      // Guards against the label sliding back to a bare "You" -- which reads
      // ambiguously when three head-to-head blocks are stacked.
      const out = fitView(luke, {});
      assert.ok(out.includes("Your JGS rank"),
        "rank versus block must label its left side 'Your JGS rank'");
    },
  },
  {
    name: "fit view: comparisons show the two numbers only, no explanation line under them",
    run: (assert) => {
      const out = fitView({ ...luke, gpa: 3.8, sat: 1390 }, {});
      assert.ok(out.includes("stat-versus"), "comparisons are still there");
      assert.ok(!out.includes("stat-versus-phrase"), "no explanation line in College Best Fit");
      assert.ok(!out.includes("Estimated from the team"), "no ranking note");
    },
  },
  {
    name: "fit view: every school has a favorite star, and an empty My colleges list explains it",
    run: (assert) => {
      const out = fitView(luke, {});
      assert.ok(out.includes('id="fit-favorites"'), "My colleges slot");
      assert.ok(out.includes("My colleges"));
      assert.ok(out.includes("Tap the ☆ on any school"), "empty list says how to add one");
      const stars = out.match(/data-fav="/g) || [];
      assert.ok(stars.length >= 25, `a star per listed school (found ${stars.length})`);
      assert.ok(out.includes('aria-pressed="false"'), "stars start off");
      assert.ok(/aria-label="Add [^"]+ to my colleges"/.test(out), "each star says what it does");
    },
  },
  {
    name: "fit view shows the top pick's head coach contact in place",
    run: (assert) => {
      // The summary card shows the coach's name and contact details directly,
      // and no longer sends the golfer off-site to a Google search.
      const out = fitView(luke, {});
      assert.ok(out.includes("coach-card"), "summary card should show a coach card");
      assert.ok(out.includes("mailto:"), "coach email should be shown");
      assert.ok(out.includes("coach-photo"), "coach headshot slot should render");
      assert.ok(out.includes('onerror="this.remove()"'),
        "a broken headshot must remove itself and reveal the initials");
      assert.ok(!out.includes("https://www.google.com/search"),
        "coach search links should be gone");
    },
  },
  {
    name: "dashboard shows the top pick's head coach contact in place",
    run: (assert) => {
      const out = dashboardView(luke, true);
      assert.ok(out.includes("coach-card"), "dashboard top pick should show a coach card");
      assert.ok(out.includes("Head coach"), "coach card should be labelled");
    },
  },
  {
    name: "fit view ships a search input and no measured-trend card",
    run: (assert) => {
      const out = fitView(luke, {});
      assert.ok(out.includes('id="p-search"'), "search input missing from fit view");
      assert.ok(!out.includes("Your measured trend"),
        "measured trend card should not be rendered any more");
      assert.ok(!out.includes("Preferences"),
        "old preferences form should not be rendered any more");
    },
  },
  {
    name: "fit view falls back to the incomplete state when rank is missing",
    run: (assert) => {
      const noRank = { ...luke, nationalRank: undefined };
      const out = fitView(noRank, {});
      assert.ok(out.includes("Almost there"),
        "no-rank golfer should hit the incomplete-state screen");
    },
  },
];
