/**
 * tests/cases-fit.js — the fit engine's maths.
 *
 * The scoring engine: scales, tiers, weights, preferences, and the golfer's
 * measured trend. Pure maths on fixed fixtures -- no network, no storage, and
 * no opinion about where the golfer's numbers came from.
 *
 * The projection / strokes-per-year-scenario suite that used to live here was
 * retired when the engine switched to comparing JGS rank against each
 * roster's senior-year JGS rank. That signal is age-normalized by
 * construction, so a 13-year-old no longer needs a what-if to be scored
 * fairly.
 */
import {
  scoreSchool,
  logScale,
  homeOf,
  nearness,
  openingShare,
  rosterRankFromTeamRank,
  TEAM_RANK_ANCHORS,
  BANDS,
  rankSchools,
  pickHighlight,
  groupByTier,
  PROGRAM_STRENGTH,
  HIGHLIGHT_BAND,
  matchesPrefs,
  tierFor,
  scale,
  hasAcademics,
  isScorable,
  yearsToGraduation,
  graduationYear,
  rankVerdict,
  gpaVerdict,
  satVerdict,
  headCoachFor,
  coachGenderFor,
  fieldsTeam,
  TIERS,
  ACADEMIC_GATE,
  rosterRankFor,
  JGS_POOL,
  GIRLS_ROSTER_FACTOR,
  rosterOutlook,
} from "../js/lib/fit.js";
import {
  measureTrend,
  seasonAverages,
  rollingScoringAvg,
} from "../js/lib/trend.js";
import { colleges, collegeById } from "../js/data/colleges.js";
import { checkCommitments } from "../tools/check-fit-commitments.mjs";
import { buildGolfer } from "../js/data/golfer.js";

const elite = { scoringAvg: 69.5, nationalRank: 8, gpa: 3.97, sat: 1540 };
const mid = { scoringAvg: 73.2, nationalRank: 165, gpa: 3.5, sat: 1200 };
const brainyButRusty = { scoringAvg: 78.0, nationalRank: 900, gpa: 4.0, sat: 1580 };
const golfOnly = { scoringAvg: 69.0, nationalRank: 5, gpa: 2.1, sat: 820 };
/** A middle schooler: real game, no academics on file. Modelled on Luke. */
const noAcademics = { scoringAvg: 81.12, nationalRank: 10557 };
const luke = buildGolfer();
// Fixture schools for the engine tests: fixed numbers (the old demo values),
// so these tests check the SCORING and stay put when real data changes. The
// real Stanford and Adrian in colleges.js carry real data now.
const stanford = Object.freeze({ id: "fixture-stanford", name: "Stanford University", division: "D1",
  conference: "ACC", region: "West", type: "Private", avgRosterSeniorJgsRank: 45, avgGPA: 3.95,
  avgSAT: 1520, tuition: 62484, acceptRate: 4, programs: { men: true, women: true } });
const adrian = Object.freeze({ id: "fixture-adrian", name: "Adrian College", division: "D3",
  conference: "MIAA", region: "Midwest", type: "Private", avgRosterSeniorJgsRank: 1100, avgGPA: 3.10,
  avgSAT: 1020, tuition: 39000, acceptRate: 74, programs: { men: true, women: true } });
void collegeById;
/** Two schools identical but for the thing under test. */
const pick = (division, overall, avgRosterSeniorJgsRank = 300) => ({
  school: { name: division + overall, division, avgRosterSeniorJgsRank },
  fit: { overall, tier: "target" },
});
export const fitCases = [
  {
    name: "rollingScoringAvg() ignores partial rounds and empty events",
    run: (assert) => {
      const events = [
        { date: "2026-01-01", rounds: [80, 22] },  // 22 is a 9-hole card
        { date: "2025-01-01", rounds: [] },        // registered, never played
        { date: "2024-01-01", rounds: [82] },
      ];
      assert.equal(rollingScoringAvg(events), 81);
      assert.equal(rollingScoringAvg([]), null);
      assert.equal(rollingScoringAvg(undefined), null);
      assert.equal(rollingScoringAvg([{ date: "2026-01-01", rounds: [] }]), null);
    },
  },
  {
    name: "pickHighlight() prefers the stronger program among comparable fits",
    run: (assert) => {
      // The D3 wins on raw score, but by less than the band -- inside the noise
      // of this data, which makes the D1 the better recommendation.
      assert.equal(pickHighlight([pick("D3", 60), pick("D1", 55)]).school.division, "D1");
    },
  },
  {
    name: "pickHighlight() will NOT reach past the band for a stronger program",
    run: (assert) => {
      // A genuinely better fit stays the answer. Ambition does not get to
      // override a gap this size, or the recommendation becomes a wish.
      const far = [pick("D3", 90), pick("D1", 90 - HIGHLIGHT_BAND - 1)];
      assert.equal(pickHighlight(far).school.division, "D3");
    },
  },
  {
    name: "pickHighlight() breaks same-division ties on the tougher roster",
    run: (assert) => {
      // Lower avg senior-year JGS rank = higher-ranked HS players = tougher.
      const ranked = [pick("D1", 80, 220), pick("D1", 78, 70)];
      assert.equal(pickHighlight(ranked).school.avgRosterSeniorJgsRank, 70);
    },
  },
  {
    name: "program strength orders D1 > D2 > NAIA > D3",
    run: (assert) => {
      assert.ok(PROGRAM_STRENGTH.D1 > PROGRAM_STRENGTH.D2);
      assert.ok(PROGRAM_STRENGTH.D2 > PROGRAM_STRENGTH.NAIA);
      assert.ok(PROGRAM_STRENGTH.NAIA > PROGRAM_STRENGTH.D3);
    },
  },
  {
    name: "pickHighlight() returns null rather than throwing on nothing",
    run: (assert) => {
      assert.equal(pickHighlight([]), null);
      assert.equal(pickHighlight(undefined), null);
    },
  },
  {
    name: "pickHighlight() changes only the CHOICE, never the fit scores",
    run: (assert) => {
      // The guard on this whole design. If featuring a D1 ever inflates what
      // that D1 scored, ambition has leaked into the engine and every number
      // in the product is suspect.
      const ranked = rankSchools(elite, colleges);
      const before = ranked.map((r) => r.fit.overall);
      pickHighlight(ranked);
      assert.deepEqual(ranked.map((r) => r.fit.overall), before);
    },
  },
  {
    name: "scale() maps best/worst onto 100/0 and clamps outside the range",
    run: (assert) => {
      assert.equal(scale(0.5, 0.5, 3.0), 100);
      assert.equal(scale(3.0, 0.5, 3.0), 0);
      assert.equal(scale(-99, 0.5, 3.0), 100);
      assert.equal(scale(99, 0.5, 3.0), 0);
    },
  },
  {
    name: "scale() handles higher-is-better ranges identically",
    run: (assert) => {
      assert.equal(scale(0.35, 0.35, -0.75), 100);
      assert.equal(scale(-0.75, 0.35, -0.75), 0);
    },
  },
  {
    name: "tier boundaries are inclusive at the threshold",
    run: (assert) => {
      assert.equal(tierFor(TIERS.likely), "likely");
      assert.equal(tierFor(TIERS.likely - 0.001), "target");
      assert.equal(tierFor(TIERS.target), "target");
      assert.equal(tierFor(TIERS.target - 0.001), "reach");
    },
  },
  {
    name: "every score and sub-score stays inside 0-100 for every golfer/school pair",
    run: (assert) => {
      for (const golfer of [elite, mid, brainyButRusty, golfOnly]) {
        for (const school of colleges) {
          const fit = scoreSchool(golfer, school);
          for (const key of ["overall", "athletic", "academic"]) {
            assert.ok(
              fit[key] >= 0 && fit[key] <= 100,
              `${key}=${fit[key]} out of range at ${school.id}`
            );
          }
        }
      }
    },
  },
  {
    name: "an elite golfer outscores a mid golfer at the same school",
    run: (assert) => {
      assert.ok(
        scoreSchool(elite, stanford).overall > scoreSchool(mid, stanford).overall
      );
    },
  },
  {
    name: "ranking well beneath the roster's HS avg produces a dominant athletic score",
    run: (assert) => {
      // Adrian's roster averaged #1100 as HS seniors; an elite golfer at #8
      // is a ratio of 0.007 -- deep into the 100 band.
      const fit = scoreSchool(elite, adrian);
      assert.ok(fit.athletic > 90, `expected >90, got ${fit.athletic}`);
    },
  },
  {
    name: "the academic gate caps a golf-only prodigy at a selective school",
    run: (assert) => {
      const fit = scoreSchool(golfOnly, stanford);
      assert.equal(fit.capped, true);
      assert.ok(fit.overall <= ACADEMIC_GATE.capOverall);
      assert.notEqual(fit.tier, "likely");
    },
  },
  {
    name: "every scored fit ships with three human-readable components",
    run: (assert) => {
      // Roster-rank + GPA + testing. Academics-only or athletic-only cases
      // ship with fewer; those are covered in their own dedicated cases.
      const fit = scoreSchool(mid, stanford);
      assert.equal(fit.components.length, 3);
      for (const c of fit.components) {
        assert.ok(c.label, "component missing label");
        assert.ok(c.detail, "component missing reasoning");
        assert.equal(typeof c.score, "number");
      }
    },
  },
  {
    name: "preferences filter the list without altering any score",
    run: (assert) => {
      const unfiltered = rankSchools(mid, colleges);
      const d3only = rankSchools(mid, colleges, { divisions: ["D3"] });
      assert.ok(d3only.length < unfiltered.length);
      assert.ok(d3only.every((r) => r.school.division === "D3"));
      const pick = d3only[0];
      const same = unfiltered.find((r) => r.school.id === pick.school.id);
      assert.equal(pick.fit.overall, same.fit.overall);
    },
  },
  {
    name: "matchesPrefs respects tuition ceiling and public-only",
    run: (assert) => {
      assert.equal(matchesPrefs(stanford, { maxTuition: 15000 }), false);
      assert.equal(matchesPrefs(stanford, { publicOnly: true }), false);
      assert.equal(matchesPrefs(collegeById["texas"], { publicOnly: true }), true);
    },
  },
  {
    name: "matchesPrefs search matches name + conference, case-insensitive",
    run: (assert) => {
      // Substring on name.
      assert.equal(matchesPrefs(stanford, { search: "stan" }), true);
      assert.equal(matchesPrefs(stanford, { search: "STAN" }), true);
      // Substring on conference.
      assert.equal(matchesPrefs(stanford, { search: stanford.conference }), true);
      // No match -> filtered out.
      assert.equal(matchesPrefs(stanford, { search: "xyzzy" }), false);
      // Empty / whitespace-only search must not empty the list.
      assert.equal(matchesPrefs(stanford, { search: "" }), true);
      assert.equal(matchesPrefs(stanford, { search: "   " }), true);
    },
  },
  {
    name: "search filter integrates through rankSchools and drops non-matches",
    run: (assert) => {
      const filtered = rankSchools(mid, colleges, { search: "stan" });
      assert.ok(filtered.length >= 1, "expected Stanford in results");
      assert.ok(
        filtered.every((r) => /stan/i.test(r.school.name) || /stan/i.test(r.school.conference || "")),
        "search leaked a non-matching school into the results"
      );
    },
  },
  {
    name: "impossible filter combos return empty, not garbage",
    run: (assert) => {
      const none = rankSchools(mid, colleges, { divisions: ["D1"], maxTuition: 1 });
      assert.equal(none.length, 0);
      assert.deepEqual(groupByTier(none), { likely: [], target: [], reach: [] });
    },
  },
  {
    name: "results come back sorted best-fit first",
    run: (assert) => {
      const ranked = rankSchools(mid, colleges);
      for (let i = 1; i < ranked.length; i += 1) {
        assert.ok(
          ranked[i - 1].fit.overall >= ranked[i].fit.overall,
          "ranking not monotonically descending"
        );
      }
    },
  },
  {
    name: "groupByTier preserves every school",
    run: (assert) => {
      const ranked = rankSchools(mid, colleges);
      const g = groupByTier(ranked);
      assert.equal(g.likely.length + g.target.length + g.reach.length, ranked.length);
    },
  },
  {
    name: "a stronger student gets a better academic fit at a selective school",
    run: (assert) => {
      assert.ok(
        scoreSchool(brainyButRusty, stanford).academic >
          scoreSchool(mid, stanford).academic
      );
    },
  },
  {
    name: "hasAcademics() requires BOTH gpa and sat",
    run: (assert) => {
      assert.equal(hasAcademics(mid), true);
      assert.equal(hasAcademics(noAcademics), false);
      assert.equal(hasAcademics({ scoringAvg: 70, nationalRank: 5, gpa: 3.5 }), false);
      assert.equal(hasAcademics({ scoringAvg: 70, nationalRank: 5, sat: 1200 }), false);
    },
  },
  {
    name: "isScorable() requires only a national rank",
    run: (assert) => {
      assert.equal(isScorable(mid), true);
      assert.equal(isScorable(noAcademics), true);
      assert.equal(isScorable({ scoringAvg: 70 }), false);
      assert.equal(isScorable({}), false);
      assert.equal(isScorable(null), false);
    },
  },
  {
    name: "a golfer with no academics is scored on athletic fit alone",
    run: (assert) => {
      const fit = scoreSchool(noAcademics, adrian);
      assert.equal(fit.academicKnown, false);
      assert.equal(fit.academic, null, "academic must be null, never 0");
      assert.equal(fit.overall, fit.athletic, "overall should equal athletic");
      assert.equal(fit.components.length, 1, "only the roster-rank component without academics");
      assert.equal(fit.components[0].key, "roster-rank");
      assert.equal(fit.capped, false, "the academic gate must not fire");
    },
  },
  {
    name: "missing academics never fabricates a score across the whole database",
    run: (assert) => {
      for (const school of colleges) {
        const fit = scoreSchool(noAcademics, school);
        assert.equal(fit.academic, null);
        assert.ok(Number.isFinite(fit.overall));
        assert.ok(fit.overall >= 0 && fit.overall <= 100);
      }
    },
  },
  {
    name: "a golfer with academics but no rank is scored on academics alone",
    run: (assert) => {
      // Symmetric to the noAcademics case. Refuses to guess a rank the same
      // way it refuses to guess a GPA.
      const noRank = { gpa: 3.9, sat: 1450 };
      const fit = scoreSchool(noRank, stanford);
      assert.equal(fit.rankKnown, false);
      assert.equal(fit.athletic, null, "athletic must be null, never 0");
      assert.equal(fit.overall, fit.academic);
      assert.equal(fit.components.length, 2, "gpa + testing only");
    },
  },
  {
    name: "a golfer with neither rank nor academics is unscorable, not zero",
    run: (assert) => {
      const blank = { scoringAvg: 74 };
      const fit = scoreSchool(blank, stanford);
      assert.equal(fit.overall, null);
      assert.equal(fit.athletic, null);
      assert.equal(fit.academic, null);
    },
  },
  {
    name: "rankSchools drops unscorable schools rather than sorting nulls",
    run: (assert) => {
      const blank = { scoringAvg: 74 };
      const ranked = rankSchools(blank, colleges);
      assert.equal(ranked.length, 0);
    },
  },
  {
    name: "ranking still works end to end for a golfer with no academics",
    run: (assert) => {
      const ranked = rankSchools(noAcademics, colleges);
      assert.equal(ranked.length, colleges.filter((c) => fieldsTeam(c, "men")).length);
      for (let i = 1; i < ranked.length; i += 1) {
        assert.ok(ranked[i - 1].fit.overall >= ranked[i].fit.overall);
      }
    },
  },
  {
    name: "graduationYear parses 'Class of YYYY' and survives junk",
    run: (assert) => {
      assert.equal(graduationYear({ class_year: "Class of 2031" }), 2031);
      assert.equal(graduationYear({ class_year: "2027" }), 2027);
      assert.equal(graduationYear({ class_year: "" }), null);
      assert.equal(graduationYear({}), null);
    },
  },
  {
    name: "yearsToGraduation counts from the supplied date",
    run: (assert) => {
      const at = (y) => new Date(`${y}-06-01T12:00:00`);
      assert.equal(yearsToGraduation({ class_year: "Class of 2031" }, at(2026)), 5);
      assert.equal(yearsToGraduation({ class_year: "Class of 2027" }, at(2026)), 1);
    },
  },
  {
    name: "rankVerdict() classifies ahead / behind / level and expresses the ratio",
    run: (assert) => {
      const ahead = rankVerdict(50, 200);      // you're 4x ahead
      assert.equal(ahead.direction, "ahead");
      assert.equal(ahead.multiple, 4);
      assert.ok(ahead.phrase.includes("ahead"));

      const behind = rankVerdict(10557, 340);  // Luke-ish
      assert.equal(behind.direction, "behind");
      assert.ok(behind.multiple > 10);
      assert.ok(behind.phrase.includes("behind"));

      const level = rankVerdict(100, 100);
      assert.equal(level.direction, "level");
      assert.ok(level.phrase.toLowerCase().includes("level"));

      // Big gaps snap to whole numbers, small gaps keep one decimal.
      assert.equal(rankVerdict(50, 100).multiple, 2);
      assert.equal(rankVerdict(80, 100).multiple, 1.3);

      // Junk inputs don't crash and don't lie.
      assert.equal(rankVerdict(100, 0).phrase, "");
      assert.equal(rankVerdict(100, -5).phrase, "");
    },
  },
  {
    name: "the roster-rank component's detail borrows rankVerdict's wording",
    run: (assert) => {
      // One source of truth for the sentence -- if this ever splits, the
      // number on screen and the phrase next to it can disagree.
      const golfer = { nationalRank: 200 };
      const school = { avgRosterSeniorJgsRank: 100 };
      const fit = scoreSchool(golfer, school);
      const roster = fit.components.find((c) => c.key === "roster-rank");
      assert.ok(roster.detail.includes("behind"));
      assert.ok(roster.detail.includes("HS-senior"));
    },
  },
  {
    name: "gpaVerdict() reports delta as ahead / behind / level",
    run: (assert) => {
      const ahead = gpaVerdict(3.9, 3.7);
      assert.equal(ahead.direction, "ahead");
      assert.equal(ahead.delta, 0.2);
      assert.ok(ahead.phrase.includes("+0.20"));
      assert.ok(ahead.phrase.toLowerCase().includes("above"));

      const behind = gpaVerdict(3.2, 3.85);
      assert.equal(behind.direction, "behind");
      assert.ok(behind.phrase.includes("0.65"));
      assert.ok(behind.phrase.toLowerCase().includes("below"));

      // Inside the noise threshold -> level, no misleading "+0.01" claim.
      assert.equal(gpaVerdict(3.51, 3.50).direction, "level");

      // Junk inputs must not throw or lie.
      assert.equal(gpaVerdict(3.5, null).phrase, "");
      assert.equal(gpaVerdict(undefined, 3.5).direction, "level");
    },
  },
  {
    name: "satVerdict() reports delta as ahead / behind / level",
    run: (assert) => {
      const ahead = satVerdict(1450, 1300);
      assert.equal(ahead.direction, "ahead");
      assert.equal(ahead.delta, 150);
      assert.ok(ahead.phrase.includes("+150"));

      const behind = satVerdict(1100, 1400);
      assert.equal(behind.direction, "behind");
      assert.ok(behind.phrase.includes("300"));
      assert.ok(behind.phrase.toLowerCase().includes("below"));

      // Within ten points is inside the noise threshold.
      assert.equal(satVerdict(1355, 1350).direction, "level");

      assert.equal(satVerdict(1400, null).phrase, "");
      assert.equal(satVerdict(NaN, 1400).direction, "level");
    },
  },
  {
    name: "gpa + testing component details borrow the verdict wording",
    run: (assert) => {
      // Same DRY guarantee as the roster-rank component: the sentence on
      // screen matches the verdict on the versus block.
      const fit = scoreSchool(
        { nationalRank: 100, gpa: 3.9, sat: 1450 },
        { avgRosterSeniorJgsRank: 200, avgGPA: 3.7, avgSAT: 1300 }
      );
      const gpa = fit.components.find((c) => c.key === "gpa");
      const testing = fit.components.find((c) => c.key === "testing");
      assert.ok(gpa.detail.toLowerCase().includes("above"));
      assert.ok(testing.detail.includes("+150"));
    },
  },
  {
    name: "coachGenderFor defaults to men and honours women when set",
    run: (assert) => {
      assert.equal(coachGenderFor({}), "men");
      assert.equal(coachGenderFor(null), "men");
      assert.equal(coachGenderFor({ gender: "men" }), "men");
      assert.equal(coachGenderFor({ gender: "women" }), "women");
      // Anything unrecognised falls back to men rather than to "unknown",
      // because the UI needs a team to look a coach up, not a shrug.
      assert.equal(coachGenderFor({ gender: "nonbinary" }), "men");
    },
  },
  {
    name: "headCoachFor returns the coach on file for the requested team",
    run: (assert) => {
      const school = {
        name: "Stanford University",
        headCoaches: {
          men: { name: "Conrad Ray", title: "Director of Men's Golf", email: "conrad.ray@stanford.edu", phone: "650-725-2052" },
        },
      };
      const coach = headCoachFor(school, "men");
      assert.equal(coach.name, "Conrad Ray");
      assert.equal(coach.email, "conrad.ray@stanford.edu");
      assert.equal(coach.phone, "650-725-2052");
      // No women's entry on file -> null, never the men's coach by mistake.
      assert.equal(headCoachFor(school, "women"), null);
    },
  },
  {
    name: "headCoachFor returns null when no coach is on file",
    run: (assert) => {
      assert.equal(headCoachFor({ name: "Nowhere U" }, "men"), null);
      assert.equal(headCoachFor({ headCoaches: null }, "men"), null);
      assert.equal(headCoachFor({ headCoaches: { men: { name: "  " } } }, "men"), null);
      assert.equal(headCoachFor(null), null);
    },
  },
  {
    name: "headCoachFor treats blank email/phone as unpublished",
    run: (assert) => {
      // A stored empty string is a common data-entry bug -- it must render
      // as "not published", not as an empty mailto: link.
      const coach = headCoachFor({
        headCoaches: { men: { name: "Jack Kennedy", title: "", email: "  ", phone: "" } },
      });
      assert.equal(coach.email, null);
      assert.equal(coach.phone, null);
      assert.equal(coach.title, "Head Coach");
      assert.equal(coach.photo, null);
    },
  },
  {
    name: "headCoachFor keeps https photos and drops anything else",
    run: (assert) => {
      const withPhoto = (photo) =>
        headCoachFor({ headCoaches: { men: { name: "Alan Bratton", photo } } }).photo;
      assert.equal(withPhoto("https://okstate.com/a.jpg"), "https://okstate.com/a.jpg");
      assert.equal(withPhoto("http://okstate.com/a.jpg"), null);
      assert.equal(withPhoto("javascript:alert(1)"), null);
      assert.equal(withPhoto(undefined), null);
    },
  },
  {
    name: "every college row with a coach on file has a name and a source",
    run: (assert) => {
      for (const c of colleges) {
        for (const team of ["men", "women"]) {
          const coach = c.headCoaches?.[team];
          if (!coach) continue;
          assert.ok(coach.name && coach.name.trim(), `${c.id} ${team}: coach name missing`);
          assert.ok(/^https:\/\//.test(coach.source), `${c.id} ${team}: coach source URL missing`);
          assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(coach.checked), `${c.id} ${team}: no checked date`);
          if (coach.email) assert.ok(/^[^@\s]+@[^@\s]+\.[a-z]+$/i.test(coach.email), `${c.id} ${team}: bad email`);
          if (coach.photo) assert.ok(/^https:\/\//.test(coach.photo), `${c.id} ${team}: photo must be https`);
        }
      }
      // Every hand-set program but one (WashU lists no men's team) carries a men's coach.
      const handSet = colleges.filter((c) => c.handEntered);
      assert.equal(handSet.filter((c) => c.headCoaches?.men).length, handSet.length - 1);
    },
  },
  {
    name: "Luke at #10,557 is Reach almost everywhere, Target only at the weakest-ranked D3 and NAIA teams",
    run: (assert) => {
      // Under the OLD engine this outcome was the whole reason projection
      // existed -- a middle-schooler compared to current college roster
      // scoring averages had no path forward. Under the NEW rank-vs-rank
      // engine the answer is the same when the golfer's rank is genuinely
      // 10,000+ places behind every roster in the database: honest, not
      // hopeful. The right way to help him is to ship college rows whose
      // rosters actually recruited players ranked outside the top 1,000 as
      // HS seniors -- not to bolt a fabricated improvement rate on top.
      //
      // With each team's own national ranking, the weakest-ranked D3 rosters
      // are estimated near #5,000, so a #10,557 golfer is about 2x behind them:
      // a realistic Target. Nothing is Likely, and every Target is a D3 or NAIA
      // team in the bottom fifth of its division's rankings.
      const groups = groupByTier(rankSchools(luke, colleges));
      assert.equal(groups.likely.length, 0);
      assert.ok(groups.target.length > 0 && groups.target.length < 60, `${groups.target.length} targets`);
      for (const { school } of groups.target) {
        assert.ok(["D3", "NAIA"].includes(school.division), `${school.name} is ${school.division}`);
        assert.ok(school.teamRank.rank / school.teamRank.of > 0.8, `${school.name} is not a bottom-fifth team`);
      }
      assert.equal(
        groups.target.length + groups.reach.length,
        colleges.filter((c) => fieldsTeam(c, "men")).length,
      );
    },
  },

  // ---- measured trend -------------------------------------------------
  {
    name: "seasonAverages buckets by season and drops partial rounds",
    run: (assert) => {
      const seasons = seasonAverages(luke.tournaments);
      assert.equal(seasons.length, 3, "2024, 2025, 2026");
      assert.deepEqual(seasons.map((s) => s.season), ["2024", "2025", "2026"]);
      // The 22 at Kiawah is a partial card and must be excluded.
      const all = luke.tournaments.flatMap((e) => e.rounds);
      assert.ok(all.includes(22), "fixture should contain the partial round");
      assert.ok(
        seasons.every((s) => s.best >= 55),
        "a partial round leaked into the season stats"
      );
    },
  },
  {
    name: "Luke's measured trend is flat, and honestly flagged as noisy",
    run: (assert) => {
      const t = measureTrend(luke.tournaments);
      assert.equal(t.measurable, true);
      assert.ok(
        Math.abs(t.strokesPerYear) < 1,
        `expected a near-flat trend, got ${t.strokesPerYear}`
      );
      assert.ok(t.volatility > 3, "junior scoring is volatile; we should say so");
      assert.equal(t.reliable, false, "noise exceeds signal - must not claim a trajectory");
      assert.ok(t.note.toLowerCase().includes("noise"));
    },
  },
  {
    name: "a golfer with too little history reports no measurable trend",
    run: (assert) => {
      const t = measureTrend([
        { season: "2026", rounds: [74, 75, 76, 77] },
      ]);
      assert.equal(t.measurable, false);
      assert.equal(t.strokesPerYear, null);
      assert.equal(t.reliable, false);
      assert.ok(t.note.length > 0, "must explain itself rather than show a blank");
    },
  },
  {
    name: "measureTrend detects a genuine, low-noise improvement",
    run: (assert) => {
      const t = measureTrend([
        { season: "2024", rounds: [80, 80, 81, 79] },
        { season: "2025", rounds: [77, 77, 78, 76] },
        { season: "2026", rounds: [74, 74, 75, 73] },
      ]);
      assert.equal(t.measurable, true);
      assert.ok(t.strokesPerYear < -2, `expected clear improvement, got ${t.strokesPerYear}`);
      assert.equal(t.reliable, true, "a clean signal should be reported as reliable");
    },
  },
  {
    name: "girls are compared on the girls' list, with the factor real commitments support",
    run: (assert) => {
      const school = { id: "x", division: "D1", avgRosterSeniorJgsRank: 1208, programs: { men: true, women: true } };
      assert.equal(rosterRankFor(school, "men"), 1208);
      assert.equal(rosterRankFor(school, "women"), Math.round(1208 * GIRLS_ROSTER_FACTOR));
      assert.equal(rosterRankFor({ ...school, womenRosterRank: 90 }, "women"), 90, "a measured number wins");
      // 2024 commitment lists: women's programs sign girls about as far down
      // the girls' list as men's programs sign boys on the boys' list, so the
      // same rank on each list scores the same.
      const girl = { nationalRank: 422, gender: "women" };
      const boy = { nationalRank: Math.round(422 / GIRLS_ROSTER_FACTOR), gender: "men" };
      const g = rankSchools(girl, [school])[0];
      const b = rankSchools(boy, [school])[0];
      assert.equal(g.fit.athletic, b.fit.athletic, "same standing, same athletic fit");
      assert.equal(g.school.rankScale, "girls");
      assert.match(g.fit.components.find((c) => c.key === "rank")?.detail ?? JSON.stringify(g.fit), /girls' rankings/);
    },
  },
  {
    name: "no invented numbers reach a family: hand-entered schools use real data",
    run: (assert) => {
      for (const c of colleges.filter((x) => x.handEntered)) {
        assert.equal(c.avgGPA ?? null, null, `${c.id} still has an invented GPA`);
        assert.ok(["conference-estimate", "team-ranking"].includes(c.rankSource), `${c.id} rank is not a labelled estimate`);
        assert.equal(c.nationalRank, undefined, `${c.id} still has an invented team rank`);
      }
      const ok = collegeById["oklahoma-st"];
      assert.equal(ok.name, "Oklahoma State University");
      assert.ok(ok.avgSAT !== 1230 || ok.tuition !== 26898, "Oklahoma State should carry Scorecard figures, not the demo ones");
    },
  },
  {
    name: "roster outlook counts who will have graduated by the golfer's first fall",
    run: (assert) => {
      // 2026-27 season: seniors leave after spring 2027, juniors 2028,
      // sophomores 2029, freshmen 2030; grad students are in their last year.
      const school = { rosterSeason: "2026-27", rosters: { men: { size: 11, byYear: { 1: 3, 2: 2, 3: 1, 4: 4, 5: 1 } } } };
      const c27 = rosterOutlook(school, { class_year: "Class of 2027", gender: "men" });
      assert.equal(c27.leaving, 5, "seniors + grad students");
      assert.equal(rosterOutlook(school, { class_year: "Class of 2028" }).leaving, 6);
      assert.equal(rosterOutlook(school, { class_year: "Class of 2029" }).leaving, 8);
      assert.match(rosterOutlook(school, { class_year: "Class of 2031" }).text, /all will have graduated by fall 2031/);
      assert.match(rosterOutlook(school, {}).text, /5 in their final season/);
      assert.equal(rosterOutlook(school, { gender: "women" }), null, "no women's roster on file -> nothing shown");
      assert.equal(rosterOutlook({ rosterSeason: "2026-27" }, {}), null);
    },
  },
  {
    name: "rank scoring is logarithmic: each doubling of the gap costs the same points",
    run: (assert) => {
      const at = (r) => logScale(r, BANDS.rankBest, BANDS.rankWorst);
      assert.equal(at(BANDS.rankBest), 100);
      assert.equal(at(BANDS.rankWorst), 0);
      const step1 = at(2) - at(4);
      const step2 = at(8) - at(16);
      assert.ok(Math.abs(step1 - step2) < 1e-9, `${step1} vs ${step2}`);
      assert.ok(at(5) > at(50), "5x behind must beat 50x behind");
    },
  },
  {
    name: "a young golfer far down the rankings still gets schools ranked, not all zeros",
    run: (assert) => {
      const ranked = rankSchools({ name: "Young Golfer", nationalRank: 10557 }, colleges);
      const distinct = new Set(ranked.map((r) => r.fit.athletic));
      assert.ok(distinct.size >= 4, `only ${distinct.size} distinct scores`);
      assert.ok(Math.max(...distinct) > 30, "the most reachable schools should score well above zero");
    },
  },
  {
    name: "tied schools are ordered by closeness to home, not alphabetically",
    run: (assert) => {
      assert.deepEqual(homeOf({ hometown: "Charlotte, NC" }), { state: "NC", region: "Southeast" });
      assert.deepEqual(homeOf({ hometown: "Somewhere" }), {});
      const home = homeOf({ hometown: "Charlotte, NC" });
      assert.equal(nearness({ state: "NC", region: "Southeast" }, home), 2);
      assert.equal(nearness({ state: "GA", region: "Southeast" }, home), 1);
      assert.equal(nearness({ state: "WI", region: "Midwest" }, home), 0);

      // Four schools with identical scores: only closeness can order them.
      const golfer = { name: "Tie Test", nationalRank: 1000, hometown: "Charlotte, NC" };
      const school = (id, name, state, region) => ({
        id, name, state, region, division: "D3", avgRosterSeniorJgsRank: 1000, programs: { men: true, women: true },
      });
      const ranked = rankSchools(golfer, [
        school("a", "Aardvark College", "WI", "Midwest"),
        school("b", "Banyan College", "GA", "Southeast"),
        school("c", "Cedar College", "NC", "Southeast"),
        school("d", "Dogwood College", "TX", "Southwest"),
      ]);
      assert.equal(new Set(ranked.map((r) => r.fit.overall)).size, 1, "all four tie");
      assert.deepEqual(ranked.map((r) => r.school.id), ["c", "b", "a", "d"],
        "home state, then home region, then by name");
    },
  },
  {
    name: "roster openings count as a share, so a big roster doesn't win ties for being big",
    run: (assert) => {
      assert.equal(openingShare({ size: 37, leaving: 37 }), 1);
      assert.equal(openingShare({ size: 8, leaving: 8 }), 1);
      assert.equal(openingShare({ size: 10, leaving: 3 }), 0.3);
      assert.equal(openingShare(null), 0);
    },
  },
  {
    name: "a team's national ranking sets its roster number: higher-ranked teams are tougher",
    run: (assert) => {
      assert.equal(rosterRankFromTeamRank("D1", 1, 311), TEAM_RANK_ANCHORS.D1.best);
      assert.equal(rosterRankFromTeamRank("D1", 311, 311), TEAM_RANK_ANCHORS.D1.worst);
      assert.ok(rosterRankFromTeamRank("D1", 50, 311) < rosterRankFromTeamRank("D1", 150, 311));
      // Girls' teams use the calibrated girls' factor.
      assert.equal(rosterRankFromTeamRank("D1", 50, 285, "girls"),
        Math.round(rosterRankFromTeamRank("D1", 50, 285, "boys") * GIRLS_ROSTER_FACTOR));
      assert.equal(rosterRankFromTeamRank("JUCO", 1, 10), null, "no anchors, no number");
      assert.equal(rosterRankFromTeamRank("NAIA", 1, 170), TEAM_RANK_ANCHORS.NAIA.best);
      assert.equal(rosterRankFromTeamRank("D1", 0, 311), null);
    },
  },
  {
    name: "schools in one conference no longer share one roster number",
    run: (assert) => {
      const sec = colleges.filter((c) => c.conference === "Southeastern" && c.programs?.men);
      assert.ok(sec.length > 10);
      assert.ok(new Set(sec.map((c) => c.avgRosterSeniorJgsRank)).size > 10, "SEC schools should differ");
      const ranked = colleges.filter((c) => c.rankSource === "team-ranking");
      assert.ok(ranked.length > 700, `only ${ranked.length} schools carry a team ranking`);
      // Women's numbers come from the WOMEN'S rankings, not the men's.
      const both = colleges.find((c) => c.teamRank && c.womenTeamRank && c.teamRank.rank !== c.womenTeamRank.rank);
      assert.ok(both, "some school ranks differently for men and women");
      assert.equal(both.womenRankSource, "team-ranking");
    },
  },
  {
    name: "real college commitments mostly land in Target or Likely for the college chosen",
    run: (assert) => {
      // 2024 AJGA commitment lists (tools/data/ajga-commitments-2024). These
      // players DID commit to these colleges, so a sound model rates most of
      // them reachable. Before calibration 46% came out Reach.
      const { results, tiers } = checkCommitments();
      assert.ok(results.length >= 100, `only ${results.length} commitments scored`);
      const reachable = (tiers.likely + tiers.target) / results.length;
      assert.ok(reachable >= 0.8, `only ${Math.round(reachable * 100)}% of real commitments are Target or Likely`);
      // ...but not everything is a sure thing: some players do sign at stretch schools.
      assert.ok(tiers.likely / results.length < 0.9, "the model has gone soft: nearly every commitment is Likely");
    },
  },
];
