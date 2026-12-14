/**
 * data/provenance.js — where every number on screen actually came from.
 *
 * WHY THIS FILE EXISTS
 * The person building this product is not a golfer, and neither is the agent
 * that wrote it. That is a normal situation and a survivable one -- but it
 * means nobody involved can look at "average senior-year JGS rank 320" and
 * instinctively think "that is wrong". The usual safety net (domain
 * intuition) is absent.
 *
 * So the software has to carry the warning itself, in one place, and show it in
 * the UI rather than burying it in a README nobody opens twice.
 *
 * RULE: if you add a field to the app, add its provenance here. A number with
 * no entry in this file is a number nobody has vouched for.
 *
 * `status` is deliberately blunt:
 *   "real"        - sourced from a real system, traceable, safe to show.
 *   "fabricated"  - invented to make the demo move. MUST NOT ship.
 *   "assumption"  - a modelling choice, not a measurement. User-visible.
 */

export const STATUS = Object.freeze({
  real: { label: "Real", tone: "likely" },
  fabricated: { label: "Invented", tone: "reach" },
  assumption: { label: "Assumption", tone: "target" },
});

export const PROVENANCE = Object.freeze([
  {
    group: "Golfer profile",
    status: "real",
    what: "Name, hometown, class year, age, photo, height, weight and bio",
    source: "Read from the golfer's own recruiting page",
  },
  {
    group: "Golfer profile",
    status: "real",
    what: "GPA and SAT/ACT, when the family adds them",
    source: "Read from the golfer's own recruiting page. ACT scores are converted to their SAT equivalent",
  },
  {
    group: "Golfer profile",
    status: "real",
    what: "Tournament results, scoring average and rankings",
    source: "Entered by the family or filled in from Drip Golf Tour records, then published on the golfer's recruiting page",
  },
  {
    group: "College database",
    status: "assumption",
    what: "Every average senior-year JGS rank of the current roster",
    source: "Estimated, and marked '(est.)' on screen. For about 95% of men's and 88% of women's teams it comes from the team's own place in the official NCAA team rankings (Scoreboard, powered by Clippd, final 2025-26), mapped within each division: D1 from about #100 (top team) to #2,500 (last), D2 #300-3,000, D3 #400-5,000, NAIA #300-4,000 (from the NAIA rankings). The D1 range and the women's treatment are checked against 123 real 2024 college commitments from AJGA commitment lists, where 92% of players land in Target or Likely for the college they chose; D2, D3 and NAIA are not yet checked. Women's teams use the women's rankings and are compared on the girls' list. Unranked teams fall back to an estimate from their conference",
  },
  {
    group: "College database",
    status: "real",
    what: "Each team's national ranking (men's and women's, D1-D3 and NAIA)",
    source: "NCAA and NAIA team rankings by Scoreboard, powered by Clippd (scoreboard.clippd.com), final 2025-26 rankings updated Jun 8, 2026",
  },
  {
    group: "College database",
    status: "real",
    what: "167 NAIA golf programs: name, city, state, conference, website, teams",
    source: "Wikipedia's List of NAIA institutions (membership, location, conference) and each school's Wikipedia page (website), matched to the 2025-26 NAIA team rankings. No admissions or tuition data on file, so NAIA schools are scored on golf alone",
  },
  {
    group: "College database",
    status: "real",
    what: "SAT, tuition and acceptance rate for the 27 original programs",
    source: "College Scorecard, US Dept. of Education, the same as every other program. No school has an average GPA on file: there is no free public source for it",
  },
  {
    group: "College database",
    status: "real",
    what: "Every NCAA D1-D3 program with a men's or women's golf team: name, division, conference, state, website, which teams it fields",
    source: "NCAA member directory",
  },
  {
    group: "College database",
    status: "real",
    what: "Average SAT, admission rate and tuition for those programs",
    source: "College Scorecard, US Dept. of Education (Most Recent Cohorts - Institution). No GPA is published there, so academic fit for these schools runs on SAT alone",
  },
  {
    group: "Fit model",
    status: "assumption",
    what: "Component weights (athletic 62 / academic 38, GPA 55 / SAT 45 inside academic)",
    source: "A modelling choice. Not validated against any recruiting outcome data",
  },
  {
    group: "Fit model",
    status: "assumption",
    what: "Athletic score curve (rank ratio 0.5 -> 100, 30 -> 0, on a log scale)",
    source: "A modelling choice. The 'rank twice as high as the roster averaged' ceiling, the 'thirty times further down the list' floor and the log scale (each doubling of the gap costs the same points) are picks, not measurements",
  },
  {
    group: "Fit model",
    status: "assumption",
    what: "Tier thresholds (Likely 78+, Target 58+)",
    source: "A modelling choice. Not validated against any recruiting outcome data",
  },
  {
    group: "Coach outreach",
    status: "real",
    what: "Head coach name, title, email, phone and photo for the 27 original programs' men's teams",
    source: "Copied by hand from each program's official athletics staff page, verified Sep 2026. Email or phone shows as 'not published' where the school does not list one; never guessed",
  },
  {
    group: "Coach outreach",
    status: "real",
    what: "Head coach name, title, email, phone and photo for every other men's and women's program",
    source: "Read automatically from each school's own athletics 'Coaches' page, exactly as the school publishes it. A school whose page could not be read shows 'Contact not on file yet'",
  },
]);

/** Counts for the summary line, so it can never drift from the table. */
export function provenanceSummary() {
  const tally = { real: 0, fabricated: 0, assumption: 0 };
  for (const row of PROVENANCE) tally[row.status] += 1;
  return tally;
}

/** True while any fabricated data remains. Gate real launches on this. */
export const hasFabricatedData = () =>
  PROVENANCE.some((row) => row.status === "fabricated");
