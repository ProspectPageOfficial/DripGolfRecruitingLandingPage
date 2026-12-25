/**
 * "Build your schedule": the tour schedule readers (js/data/event-sources.js),
 * the nightly job (_lib/event-jobs.mjs), /api/events and adding an event to a
 * golfer's Upcoming Schedule. Fixtures are trimmed copies of the tours' real
 * pages (read Dec 2026), so a reader that stops matching fails here first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  parseDripSchedule, parseAjgaSchedule, ajgaPageKey, parseShotstatJson, parseShotstatHtml,
  parseUsKidsIndex, parseUsKidsTour, yearlessRange, parseApjgtPage, apjgtTotal, parseFjtSchedule, labelRange, filterEvents, homeState, linkTours, upcomingOnly, TOURS, eventTier, TIERS, registration,
} from "../../js/data/event-sources.js";
import { runEvents, nightTasks } from "../../netlify/functions/_lib/event-jobs.mjs";
import { setDbForTests } from "../../netlify/functions/_lib/db.mjs";
import { devDb } from "../../netlify/functions/_lib/db-dev.mjs";
import events from "../../netlify/functions/events.mjs";
import upcoming from "../../netlify/functions/upcoming-tournaments.mjs";
import signup from "../../netlify/functions/signup.mjs";
import login from "../../netlify/functions/login.mjs";

/* ---------------------------------------------------------------- fixtures */

const DRIP = `<div class="schedule__list"><div class="schedule__group"><div class="schedule__month">January 2027</div>
<div class="schedule__card" data-category="104" data-tour="17"
  data-search="dgt &quot;winter series&quot; at talamore southern pines, nc winter series 1/9 01/09 1/9/2027 january 9 saturday 2027 1/10 01/10 1/10/2027 january 10 sunday 2027">
  <div class="schedule__date"><span class="schedule__date-main">January 9&#x2013;10</span></div>
  <div class="schedule__body"><div class="schedule__tags"><span class="schedule__category">Winter Series</span></div>
  <div class="schedule__name"><a class="schedule__name-link" href="/tournament/33542/dgt-winter-series">DGT &quot;Winter Series&quot; at Talamore and Mid-South in Pinehurst</a></div>
  <div class="schedule__meta"><span class="schedule__course">Talamore Golf Resort / Mid South Club</span>
  <span class="schedule__location">Southern Pines, NC</span></div></div>
  <div class="schedule__action"><span class="schedule__status schedule__status--full">Full</span></div>
</div>
<div class="schedule__card" data-search="no dates here"><a class="schedule__name-link" href="/tournament/1/x">Broken</a></div>
</div></div>`;

const ajgaRow = (id, start, end, name, course, loc, icon) => `<tr class="ScheduleRow" data-stripe="">
  <td class="ScheduleRow-date"><ps-dateformat format="[]" range-start="${start}" range-end="${end}"></ps-dateformat></td>
  <td class="ScheduleRow-tournament"><div class="ScheduleRow-title"><a class="Link" href="https://www.ajga.org/tournaments/${id}" data-cms-ai="0">${name}</a></div>
  <div class="ScheduleRow-description"> ${course} </div></td>
  <td class="ScheduleRow-icons"><span class="ScheduleRow-icon" data-icon="icon-letter-${icon}"></span></td>
  <td class="ScheduleRow-location"> ${loc} </td></tr>`;
const AJGA_1 = `<table>${ajgaRow("2027001", "2027-01-07", "2027-01-10", "Discover Puerto Rico Junior Championship", "Grand Reserve Golf Club", "Rio Grande, PR", "o")}
${ajgaRow("2027040", "2027-03-19", "2027-03-21", "AJGA Preview presented by Visit Sevierville / Tennessee Tourism", "Sevierville Golf Club - River Course", "Sevierville, TN", "p")}
${ajgaRow("2027090q", "2027-04-02", "2027-04-02", "Qualifier - Punta Cana Junior", "Corales Golf Club", "Punta Cana, Dominican Republic", "q")}
${ajgaRow("2027090", "2027-04-03", "2027-04-06", "Punta Cana Junior", "Corales Golf Club", "Punta Cana, Dominican Republic", "o")}
<tr class="ScheduleRow"><td><ps-dateformat range-start="2027-12-11" range-end="2027-12-13"></ps-dateformat></td><td class="ScheduleRow-tournament"><div class="ScheduleRow-title"></div></td></tr>
</table><a href="#" class="SearchResults-loadMore-target" data-load-more="" data-query="000001a1-0d80-p" data-query-value="2" rel="next">Load More</a>`;
// No "Load More" link on this page: the job keeps the key from page 1.
const AJGA_2 = `<table>${ajgaRow("2027100", "2027-06-01", "2027-06-04", "AJGA New Orleans Classic", "Bayou Oaks at City Park - South Course", "New Orleans, LA", "o")}</table>`;
const AJGA_3 = `<table>${ajgaRow("2027200", "2027-08-03", "2027-08-06", "AJGA Maryville Junior", "Mozingo Lake Golf Course", "Maryville, MO", "o")}</table>`;
const AJGA_END = "<table></table>";

const HJGT_JSON = { Upcoming: [
  { TournamentID: 33022, TournamentName: "Eagle Creek Holiday Open", CategoryName: "Open Series", Courses: ["Eagle Creek Golf Club"],
    CityState: "Orlando, FL", StartDate: "/Date(1798261200000)/", EndDate: "/Date(1798347600000)/",
    RegistrationNotice: { RegNoticeTableView: "Registration Closed" } },
  { TournamentID: 0, TournamentName: "no id" },
] };

const TJGT_HTML = `<table><tr class="upcomingrow upcomingtnmtaltrow" data-tourlink="/Tournament/TournamentDetails?TID=33745&amp;TournamentID=33745">
 <td class="datecol"><div class="upcomdatedisplay day-date-separated"> December 28 - 29 <span class="day-date-upcoming">Monday - Tuesday</span></div>
 <div class="upcomtnmtmobile citystate">San Antonio, TX</div></td>
 <td class="tnmtcol"><div class="upcomingtnmtdate upcomtnmtname">The Hill Country Holiday Classic <span class="tnmtattribute">P</span></div>
 <div class="upcomingtnmtcitystate upcoming-day-display">Monday - Tuesday</div>
 <div class="upcomingtnmtcitystate">Hill Country Golf Club - Lakes | Hill Country Golf Club - Oaks</div></td>
 <td Class="seriescol"><div Class="upcomseriestext">Elite Series</div></td>
 <td class="regcol"><div Class="tnmtregnotice"> Closes 12/27/2026 </div></td></tr>
<tr class="upcomingrow" data-tourlink="/Tournament/TournamentDetails?TID=33800"><td class="datecol"><div class="upcomdatedisplay"> January 30 - February 1 </div>
 <div class="upcomtnmtmobile citystate">Austin, TX</div></td><td><div class="upcomingtnmtdate upcomtnmtname">Winter Classic</div></td></tr></table>`;

const USKIDS_INDEX = `<table><tr><th>State</th><th>Local Tour</th><th>Director</th></tr>
<tr><td>ARIZONA</td><td><a href="/tournaments/local/find-local-tour/284896/phoenix">Phoenix</a></td><td>Dale Balvin</td></tr>
<tr><td>NORTH CAROLINA</td><td><a href="/tournaments/local/find-local-tour/507164/piedmont-triad">Piedmont Triad</a></td><td>X</td></tr>
<tr><td></td><td><a href="/tournaments/local/find-local-tour/284900/raleigh">Raleigh</a></td><td>Y</td></tr>
<tr><td>ELSEWHERE</td><td><a href="https://evil.example/tournaments/local/find-local-tour/1/x">Nope</a></td></tr></table>`;
const USKIDS_TOUR = `<h1 class="title">Piedmont Triad, NC Local Tour</h1><table>
<tr class="odd event-complete views-row-first"><td class="views-field views-field-title"><a href="/tournaments/local/find-tournament/518800/gillespie">Gillespie Park Golf Course</a></td>
<td class="views-field views-field-field-event-date"><span class="friendly-date"> Mar 8, 2026</span></td></tr>
<tr class="even"><td class="views-field views-field-title"><a href="/tournaments/local/find-tournament/518807/blair-park">Blair Park Golf Course</a></td>
<td class="views-field views-field-field-event-date"><span class="friendly-date"> Apr 12, 2027</span></td>
<td class="views-field views-field-php event-reg-date"> <span data-value="17986608001807556000">Jan 20 - Apr 7</span></td></tr>
<tr class="odd"><td class="views-field views-field-title"><a href="/tournaments/local/find-tournament/518808/the-valley">The Valley Golf Course (Tour Championship)</a></td>
<td class="views-field views-field-field-event-date"><span class="friendly-date"> May 24, 2027</span></td></tr></table>`;

const APJGT_PAGE = `<span class="ap-sched-count ap-num" aria-live="polite">3<!-- --> tournament<!-- -->s</span>
<article class="ap-sched-ev ap-sched-nothumb ap-sched-featured"><div class="ap-sched-date ap-num"><span class="sr-only">Jan 2-3, 2027</span><span aria-hidden="true"><span class="m">JAN</span><span class="d">2-3</span></span></div><div class="ap-sched-main"><div class="ap-chips"><span class="ap-badge ap-badge-type">Open Series</span><span class="ap-badge ap-badge-open"><span class="ap-dot" aria-hidden="true"></span>Registration open</span></div><a class="ap-sched-name" href="/tournaments/jekyll-island-junior-open-2027-01-02">APJGT Inaugural Open at Jekyll Island</a><span class="ap-meta">Jekyll Island Golf Club, Jekyll Island, GA<!-- -->. <span data-testid="event-format-f6">36 holes, 2 days</span></span><span class="ap-sched-season" data-testid="season-label-f6">2027 Spring<!-- --> season</span><div class="ap-chips"></div><div class="ap-sched-ranked"><span>Ranked by</span><span class="ap-sched-rank" title="Ranked by JGS" data-testid="ranking-badge-jgs">JGS</span></div></div><div class="ap-sched-closes" data-testid="reg-closes-f6" data-state="open"><span class="ap-sched-closes-lab">Registration closes</span><time class="ap-sched-closes-pill ap-num" dateTime="2026-12-25" aria-label="Dec 25, 2026 at 11:59 PM EST">DEC 25, 2026</time></div><div class="ap-sched-acts"><a class="ap-btn ap-btn-reg ap-btn-sm" href="/portal/register/f6d592ff-fbec-4cc1-baa7-8eeec532a159">Register</a></div></article>
<article class="ap-sched-ev ap-sched-nothumb"><div class="ap-sched-date ap-num"><span class="sr-only">Feb 13-15, 2027</span></div><div class="ap-sched-main"><div class="ap-chips"><span class="ap-badge ap-badge-type">Elite Series</span><span class="ap-badge ap-badge-open"><span class="ap-dot" aria-hidden="true"></span>Registration open</span></div><a class="ap-sched-name" href="/tournaments/54-hole-fort-myers-junior-open-2027-02-13">The 54 Royal Showcase</a><span class="ap-meta">Cape Royal Golf Club, Cape Coral, FL<!-- -->. <span data-testid="event-format-0c">54 holes, 3 days</span></span><span class="ap-sched-season">2027 Spring<!-- --> season</span><div class="ap-sched-ranked"><span>Ranked by</span><span class="ap-sched-rank" title="Ranked by AJGA" data-testid="ranking-badge-ajga">AJGA</span></div></div><div class="ap-sched-closes" data-state="open"><time class="ap-sched-closes-pill ap-num" dateTime="2027-02-03">FEB 3, 2027</time></div></article>
<article class="ap-sched-ev ap-sched-nothumb ap-sched-featured"><div class="ap-sched-date ap-num"><span class="sr-only">Jan 2-3, 2027</span></div><div class="ap-sched-main"><div class="ap-chips"><span class="ap-badge ap-badge-type">Open Series</span><span class="ap-badge ap-badge-full">Registration closed</span></div><a class="ap-sched-name" href="/tournaments/champions-gate-junior-open-2027-01-02">APJGT Inaugural Open at ChampionsGate</a><span class="ap-meta">International Course, Omni Champions Gate Golf Resort, ChampionsGate, FL<!-- -->. <span data-testid="event-format-53">36 holes, 2 days</span></span><span class="ap-sched-season">2027 Spring<!-- --> season</span></div><div class="ap-sched-closes ap-sched-closes-done" data-testid="reg-closes-53" data-state="closed"><span class="ap-sched-closes-lab">Registration</span><span class="ap-sched-closes-pill">Closed</span></div><div class="ap-sched-acts"><a class="ap-btn ap-btn-sm" href="/tournaments/champions-gate-junior-open-2027-01-02">View event</a></div></article>`;

const FJT_PAGE = `<div class="striped-rows"> <div class="row"> <div class="col-12 col-md-3 striped-row-div"> <h5>Jan 9-10</h5> Entries Close: December 2, 2026 </div> <div class="col-12 col-md-7 striped-row-div"> <h5 class="enterlistTitle"><a href="/Tournament/Details/ad8b019c-f383-4c29-aacc-ce5be86dcc02">FJT Skyview Open (16-18)</a></h5> Skyview at Terra Vista, Hernando, FL <div class="tournament-options-menu"> <a class="icon-teetimes" href="/Tournament/Pairings/ad8b019c-f383-4c29-aacc-ce5be86dcc02">Tee Times &amp; Info</a> &nbsp; </div> </div> <div class="col-12 col-md-2 striped-row-div d-md-flex justify-content-md-end" style="align-items: center;"> <a class="btn btn-primary btn-lg min-w-btn" href="/Tournament/Details/ad8b019c-f383-4c29-aacc-ce5be86dcc02" style="margin-top: 0;">Enter Late</a> </div> </div>
<div class="row"> <div class="col-12 col-md-3 striped-row-div"> <h5>Jan 23-24</h5> Entries Close: January 6, 2027 </div> <div class="col-12 col-md-7 striped-row-div"> <h5 class="enterlistTitle"><a href="/Tournament/Details/873d7b3a-1ec4-4896-9103-5d3cdc23e9df">FJT Bobby Jones Open (13-15)</a></h5> Bobby Jones Golf Club - Sarasota, FL <div class="tournament-options-menu"> </div> </div> <div class="col-12 col-md-2 striped-row-div"> <a class="btn btn-primary btn-lg min-w-btn" href="/Tournament/Details/873d7b3a-1ec4-4896-9103-5d3cdc23e9df">Enter</a> </div> </div>
<div class="row"> <div class="col-12 col-md-3 striped-row-div"> <h5>Feb 20-21</h5> Entries Close: January 13, 2027 </div> <div class="col-12 col-md-7 striped-row-div"> <h5 class="enterlistTitle"><a href="/Tournament/Details/11111111-2222-3333-4444-555555555555">FJT Exempt Only Championship</a></h5> Innisbrook, Palm Harbor, FL <div class="tournament-options-menu"> </div> </div> </div>
</div>`;

/* ----------------------------------------------------------------- readers */

test("Drip Golf Tour schedule: full dates from each card", () => {
  const [e, ...rest] = parseDripSchedule(DRIP);
  assert.equal(rest.length, 0, "a card with no dates is skipped");
  assert.deepEqual(e, {
    id: "dgt:33542", tour: "dgt", name: 'DGT "Winter Series" at Talamore and Mid-South in Pinehurst',
    start: "2027-01-09", end: "2027-01-10", course: "Talamore Golf Resort / Mid South Club",
    city: "Southern Pines", state: "NC", location: "Southern Pines, NC",
    url: "https://www.dripgolftour.com/tournament/33542/dgt-winter-series", kind: "Winter Series", status: "Full",
  });
});

test("AJGA schedule: rows, kinds, non-US places and the paging key", () => {
  const rows = parseAjgaSchedule(AJGA_1);
  assert.equal(rows.length, 4, "the untitled row is skipped");
  assert.deepEqual(rows.slice(2).map((r) => r.id), ["ajga:2027090q", "ajga:2027090"], "a qualifier keeps its own id");
  assert.equal(rows[0].state, "PR");
  assert.equal(rows[1].kind, "Preview");
  assert.equal(rows[1].state, "TN");
  assert.equal(rows[2].kind, "Qualifier");
  assert.equal(rows[2].state, "", "a country is not a state");
  assert.equal(rows[2].location, "Punta Cana, Dominican Republic");
  assert.equal(ajgaPageKey(AJGA_1), "000001a1-0d80-p");
  assert.equal(ajgaPageKey(AJGA_END), "");
});

test("Shotstat JSON (HJGT): Eastern calendar days, details link", () => {
  const [e, ...rest] = parseShotstatJson(HJGT_JSON, "hjgt", "https://tournaments.hjgt.org");
  assert.equal(rest.length, 0);
  assert.equal(e.id, "hjgt:33022");
  assert.equal(e.start, "2026-12-26");
  assert.equal(e.end, "2026-12-27");
  assert.equal(e.state, "FL");
  assert.equal(e.url, "https://tournaments.hjgt.org/Tournament/TournamentDetails?TID=33022");
  assert.deepEqual(parseShotstatJson(null, "hjgt", "https://x.test"), []);
});

test("Shotstat page (TJGT): yearless dates roll into the next year", () => {
  const rows = parseShotstatHtml(TJGT_HTML, "tjgt", "https://tournaments.tjgt.com", "2026-12-23");
  assert.equal(rows.length, 2);
  assert.equal(rows[0].start, "2026-12-28");
  assert.equal(rows[0].course, "Hill Country Golf Club - Lakes / Hill Country Golf Club - Oaks");
  assert.equal(rows[0].name, "The Hill Country Holiday Classic");
  assert.equal(rows[0].kind, "Elite Series");
  assert.equal(rows[0].status, "Closes 12/27/2026");
  assert.equal(rows[1].start, "2027-01-30");
  assert.equal(rows[1].end, "2027-02-01");
  assert.deepEqual(yearlessRange("December 30 - January 2", "2026-12-23"), { start: "2026-12-30", end: "2027-01-02" });
});

test("U.S. Kids Golf: tours by state, then each tour's unplayed events", () => {
  const tours = parseUsKidsIndex(USKIDS_INDEX);
  assert.deepEqual(tours.map((t) => [t.id, t.state]), [["284896", "AZ"], ["507164", "NC"], ["284900", "NC"]],
    "a blank state cell keeps the state above it; off-site links are dropped");
  const events = parseUsKidsTour(USKIDS_TOUR, tours[1]);
  assert.deepEqual(events.map((e) => [e.id, e.start, e.kind]),
    [["uskids:518807", "2027-04-12", "Local Tour"], ["uskids:518808", "2027-05-24", "Tour Championship"]]);
  assert.equal(events[0].state, "NC");
  assert.equal(events[0].location, "Piedmont Triad, NC");
  assert.equal(events[0].regStart, "2026-12-30");
  assert.equal(events[0].regEnd, "2027-04-12");
});

/* ------------------------------------------------------------------ tiers */

test("tiers follow the key: rounds, AJGA stars, invitationals", () => {
  const ev = (o) => ({ tour: "hjgt", name: "Open", kind: "", start: "2027-03-06", end: "2027-03-06", ...o });
  assert.equal(eventTier(ev({})), 1, "one day");
  assert.equal(eventTier(ev({ end: "2027-03-07" })), 2, "36 holes, no stars");
  assert.equal(eventTier(ev({ end: "2027-03-07", stars: true })), 3, "36 holes with AJGA stars");
  assert.equal(eventTier(ev({ end: "2027-03-08", stars: true })), 4, "54 holes with stars");
  assert.equal(eventTier(ev({ end: "2027-03-08", name: "Carolina Crown Invitational" })), 4);
  assert.equal(eventTier(ev({ end: "2027-03-08" })), 2, "54 holes, open, no stars: competitive, no stars");
  assert.equal(eventTier(ev({ end: "2027-03-07", kind: "Invitational" })), 4, "36-hole invitational: entry by invitation");
  assert.equal(eventTier(ev({ end: "2027-03-07", status: "Qualifying Players Only" })), 4, "entry by qualifying");
  assert.equal(eventTier(ev({ end: "2027-03-07", holes: 18 })), 1, "holes, when given, beat days");
  assert.equal(eventTier({ tour: "ajga", kind: "Qualifier", name: "Qualifier - X", start: "2027-03-11", end: "2027-03-11" }), 1);
  assert.equal(eventTier({ tour: "ajga", kind: "Preview", name: "X", start: "2027-03-19", end: "2027-03-21" }), 4, "AJGA entry is by PBE or qualifying");
  assert.equal(eventTier({ tour: "ajga", kind: "Invitational", name: "X", start: "2027-01-08", end: "2027-01-11" }), 4);
  assert.equal(TIERS.length, 4);
  assert.equal(parseShotstatJson({ Upcoming: [{ ...HJGT_JSON.Upcoming[0], RankedBy: [{ RankingAbbreviation: "AJGA" }] }] }, "hjgt", "https://x.test")[0].stars, true);
  assert.equal(parseShotstatJson(HJGT_JSON, "hjgt", "https://x.test")[0].stars, false);
  assert.equal(filterEvents([ev({}), ev({ id: "b", end: "2027-03-07" })], { tier: 2 }).length, 1);
});

/* ----------------------------------------------------------- registration */

test("registration status from what each tour shows", () => {
  const r = (status, extra = {}) => registration({ status, ...extra }, "2026-12-23");
  assert.deepEqual(r("Open"), { state: "open", note: "" }, "Drip Golf Tour");
  assert.deepEqual(r("Closes 12/28/2026"), { state: "open", note: "Closes Dec 28" }, "Shotstat");
  assert.deepEqual(r("Opens Feb 1"), { state: "soon", note: "Opens Feb 1" });
  assert.deepEqual(r("Opens 1/1/2027"), { state: "soon", note: "Opens Jan 1" });
  assert.equal(r("Registration Closed").state, "closed");
  assert.equal(r("Full").state, "full");
  assert.equal(r("Tournament Full").state, "full");
  assert.equal(r("Waitlist").state, "waitlist");
  assert.equal(r("").state, "", "AJGA's schedule says nothing");
  assert.equal(r("", { regOpen: true }).state, "open");
  assert.deepEqual(r("", { regStart: "2027-01-20", regEnd: "2027-04-07" }), { state: "soon", note: "Opens Jan 20" }, "U.S. Kids window");
  assert.deepEqual(registration({ regStart: "2026-12-01", regEnd: "2027-01-05" }, "2026-12-23"), { state: "open", note: "Closes Jan 5" });
  const list = [{ id: "a", status: "Open" }, { id: "b", status: "Full" }];
  assert.deepEqual(filterEvents(list, { openOnly: true, today: "2026-12-23" }).map((e) => e.id), ["a"]);
});

test("APJGT: dates, course and town, holes, AJGA stars, registration and register link", () => {
  const [a, b, c] = parseApjgtPage(APJGT_PAGE);
  assert.equal(apjgtTotal(APJGT_PAGE), 3);
  assert.deepEqual(
    [a.id, a.start, a.end, a.course, a.city, a.state, a.holes, a.kind, a.status, a.stars],
    ["apjgt:jekyll-island-junior-open-2027-01-02", "2027-01-02", "2027-01-03", "Jekyll Island Golf Club", "Jekyll Island", "GA", 36, "Open Series", "Closes 12/25/2026", false]);
  assert.equal(a.url, "https://apjgt.com/tournaments/jekyll-island-junior-open-2027-01-02");
  assert.equal(a.registerUrl, "https://apjgt.com/portal/register/f6d592ff-fbec-4cc1-baa7-8eeec532a159");
  assert.equal(b.stars, true);
  assert.equal(b.holes, 54);
  assert.equal(eventTier(b), 4, "54 holes with AJGA stars");
  assert.equal(eventTier(a), 2, "36 holes, no stars");
  assert.equal(c.status, "Registration Closed");
  assert.equal(c.course, "International Course, Omni Champions Gate Golf Resort");
  assert.equal(c.city, "ChampionsGate");
  assert.equal(c.registerUrl, undefined);
  assert.deepEqual(labelRange("Jan 30-Feb 1, 2027"), { start: "2027-01-30", end: "2027-02-01" });
  assert.deepEqual(labelRange("Dec 30-Jan 2, 2027"), { start: "2026-12-30", end: "2027-01-02" });
});

test("Florida Junior Tour (FSGA): dates in the page's year, entry status, course and town", () => {
  const [a, b, c] = parseFjtSchedule(FJT_PAGE, 2027, "2026-12-25");
  assert.deepEqual([a.id, a.start, a.end, a.course, a.city, a.state, a.status],
    ["fjt:ad8b019c-f383-4c29-aacc-ce5be86dcc02", "2027-01-09", "2027-01-10", "Skyview at Terra Vista", "Hernando", "FL", "Open (late entry)"]);
  assert.deepEqual(registration(a, "2026-12-25"), { state: "open", note: "Late entry" });
  assert.deepEqual([b.course, b.city, b.status], ["Bobby Jones Golf Club", "Sarasota", "Closes 1/6/2027"]);
  assert.equal(registration(c, "2026-12-25").state, "soon", "no Enter button yet");
  assert.equal(eventTier(c), 4, "exempt-only entry is a qualification process");
  assert.equal(eventTier(a), 2);
});

/* ---------------------------------------------------------------- filters */

const SAMPLE = [
  { id: "ajga:1", tour: "ajga", name: "A", start: "2027-01-01", state: "CA", course: "", location: "" },
  { id: "dgt:1", tour: "dgt", name: "B", start: "2027-01-02", state: "NC", course: "Talamore", location: "Southern Pines, NC" },
  { id: "uskids:1", tour: "uskids", name: "C", start: "2027-01-03", state: "TX", course: "", location: "" },
  { id: "tjgt:1", tour: "tjgt", name: "D", start: "2027-01-04", state: "TX", course: "", location: "" },
];

test("default view: home state plus national tours, wherever they play", () => {
  assert.deepEqual(filterEvents(SAMPLE, { state: "TX", national: true }).map((e) => e.id), ["ajga:1", "dgt:1", "uskids:1", "tjgt:1"]);
  assert.deepEqual(filterEvents(SAMPLE, { state: "NC", national: true }).map((e) => e.id), ["ajga:1", "dgt:1"],
    "a Texas U.S. Kids local tour is not national");
  assert.deepEqual(filterEvents(SAMPLE, { state: "TX" }).map((e) => e.id), ["uskids:1", "tjgt:1"]);
  assert.deepEqual(filterEvents(SAMPLE, { tour: "dgt", q: "talamore" }).map((e) => e.id), ["dgt:1"]);
  assert.equal(homeState("Apex, NC"), "NC");
  assert.equal(homeState("London"), "");
});

test("tours without a readable schedule are offered as links for their state", () => {
  const tn = linkTours("TN").map((t) => t.id);
  assert.ok(tn.includes("sneds"));
  assert.ok(tn.includes("golfweek"), "national link-only tours are listed everywhere");
  assert.ok(!tn.includes("fjt"));
  for (const t of TOURS) assert.match(t.url, /^https:\/\//, `${t.id} links somewhere`);
});

test("upcomingOnly drops finished and duplicate events, soonest first", () => {
  const list = upcomingOnly([
    { id: "a", start: "2027-02-01", end: "2027-02-02", name: "x" },
    { id: "b", start: "2026-12-20", end: "2026-12-22", name: "old" },
    { id: "a", start: "2027-02-01", name: "dup" },
    { id: "c", start: "2026-12-22", end: "2026-12-24", name: "on now" },
  ], "2026-12-23");
  assert.deepEqual(list.map((e) => e.id), ["c", "a"]);
});

/* ------------------------------------------------------------- sign-ups */

test("sign-ups are paused unless SIGNUPS_FROZEN=false; the server follows js/signups.js by default", async () => {
  const { signupsFrozen, SIGNUPS_FROZEN } = await import("../../js/signups.js");
  assert.equal(signupsFrozen({}), SIGNUPS_FROZEN);
  assert.equal(signupsFrozen({ SIGNUPS_FROZEN: "true" }), true);
  assert.equal(signupsFrozen({ SIGNUPS_FROZEN: "false" }), false);
  process.env.SIGNUPS_FROZEN = "true";
  try {
    const res = await signup(req("/api/signup", { method: "POST", body: { guardian: true, email: "paused@example.com", password: "paused-password-1", firstName: "P", lastName: "Q" } }));
    assert.equal(res.status, 403);
    assert.match((await res.json()).error, /paused/);
    assert.equal((await (await signup(req("/api/signup"))).json()).open, false);
  } finally { process.env.SIGNUPS_FROZEN = "false"; }
});

/* -------------------------------------------------------------------- job */

const DB_FILE = join(mkdtempSync(join(tmpdir(), "dgp-ev-")), "db.json");
const db = devDb(DB_FILE);
setDbForTests(db);
process.env.SIGNUPS_ENABLED = "true";
process.env.SIGNUPS_FROZEN = "false";
process.env.TOUR_SYNC = "off";
const NOW = Date.parse("2026-12-23T09:05:00Z");

function fakeSite(overrides = {}) {
  const pages = {
    "https://www.dripgolftour.com/schedule": DRIP,
    "https://www.ajga.org/schedule/2026": AJGA_END,
    "https://www.ajga.org/schedule/2027": AJGA_1,
    "https://www.ajga.org/schedule/2027?000001a1-0d80-p=2": AJGA_2,
    "https://www.ajga.org/schedule/2027?000001a1-0d80-p=3": AJGA_3,
    "https://www.ajga.org/schedule/2027?000001a1-0d80-p=4": AJGA_END,
    "https://tournaments.tjgt.com/tournament": TJGT_HTML,
    "https://tournaments.uskidsgolf.com/tournaments/local-tours/find-local-tour/us-spring-local-tours": USKIDS_INDEX,
    "https://tournaments.uskidsgolf.com/tournaments/local/find-local-tour/507164/piedmont-triad": USKIDS_TOUR,
    ...overrides,
  };
  const asked = [];
  const fetchPage = async (url) => {
    asked.push(url);
    if (url === "https://apjgt.com/tournaments") return APJGT_PAGE;
    if (url === "https://www.fsga.org/TournamentCategory/EnterList/0eca5fff-9b07-45ad-87cd-d7bbc566424a?year=2027") return FJT_PAGE;
    if (url in pages) { if (pages[url] instanceof Error) throw pages[url]; return pages[url]; }
    return "<html></html>";
  };
  return { fetchPage, asked };
}

test("the nightly job reads every tour, spans runs, and saves the schedule", async () => {
  const site = fakeSite();
  let t = NOW;
  const clock = () => (t += 5);
  // A tiny budget forces the work over several runs, as on Netlify.
  let summary;
  for (let i = 0; i < 40; i++) {
    summary = await runEvents({ db, fetchPage: site.fetchPage, clock, budgetMs: 40 });
    if (summary.events !== undefined || summary.skipped) break;
  }
  assert.ok(summary.events > 0, JSON.stringify(summary));
  const saved = await db.getTourState("events");
  const ids = saved.events.map((e) => e.id);
  for (const id of ["dgt:33542", "ajga:2027001", "ajga:2027100", "ajga:2027200", "ajga:2027090q", "ajga:2027090", "apjgt:54-hole-fort-myers-junior-open-2027-02-13", "fjt:873d7b3a-1ec4-4896-9103-5d3cdc23e9df", "tjgt:33745", "uskids:518807"]) {
    assert.ok(ids.includes(id), `${id} saved`);
  }
  assert.ok(!ids.includes("uskids:518800"), "played events are not saved");
  assert.ok(!site.asked.some((u) => u.includes("evil.example")), "only tour sites are read");
  assert.deepEqual(await runEvents({ db, fetchPage: site.fetchPage, clock }), { skipped: true }, "once a night");
  assert.equal(nightTasks("2026-12-23").filter((x) => x.kind === "ajga").map((x) => x.year).join(), "2026,2027");
});

test("a tour whose site is down keeps last night's events", async () => {
  const site = fakeSite({ "https://www.dripgolftour.com/schedule": new Error("503") });
  const clock = () => NOW + 86_400_000; // the next night
  await runEvents({ db, fetchPage: site.fetchPage, clock, budgetMs: 60_000 });
  const saved = await db.getTourState("events");
  assert.ok(saved.events.some((e) => e.id === "dgt:33542"), "Drip Golf events kept");
  assert.equal(saved.tours.dgt.ok, false);
  assert.equal(saved.tours.ajga.ok, true);
  assert.match(saved.tours.dgt.errors[0], /503/, "why a tour failed is saved");
});

/* ----------------------------------------------------------------- the API */

const req = (url, { method = "GET", slug, token, body } = {}) => new Request(`http://pages.test${url}`, {
  method,
  headers: { "Content-Type": "application/json", host: "pages.test", ...(slug && { "X-Golfer": slug }), ...(token && { Authorization: `Bearer ${token}` }) },
  body: body === undefined ? undefined : JSON.stringify(body),
});

test("/api/events serves the saved schedule", async () => {
  const res = await events(req("/api/events"));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.ok(body.events.length > 0);
  assert.ok(body.updatedAt);
});

test("adding an event puts it on the Upcoming Schedule once, with its tour", async () => {
  const made = await (await signup(req("/api/signup", { method: "POST", body: {
    guardian: true, email: "sched@example.com", password: "sched-password-1", firstName: "Sam", lastName: "Shed",
    hometown: "Apex, NC", classYear: "Class of 2029",
  } }))).json();
  const slug = made.slug;
  const session = (await (await login(req("/api/login", { method: "POST", slug, body: { email: "sched@example.com", password: "sched-password-1" } }))).json()).session;
  assert.ok(slug && session?.access_token, JSON.stringify(made));
  const event = { name: "Eagle Creek Holiday Open", date: "2027-12-26", endDate: "2027-12-27", location: "Orlando, FL", registrationUrl: "https://tournaments.hjgt.org/Tournament/TournamentDetails?TID=33022", tour: "HJGT", eventId: "hjgt:33022", tier: 2 };

  const anon = await upcoming(req("/api/upcoming-tournaments", { method: "POST", slug, body: event }));
  assert.equal(anon.status, 401, "only the owner adds");

  const first = await upcoming(req("/api/upcoming-tournaments", { method: "POST", slug, token: session.access_token, body: event }));
  assert.equal(first.status, 201);
  const again = await upcoming(req("/api/upcoming-tournaments", { method: "POST", slug, token: session.access_token, body: event }));
  assert.equal(again.status, 200, "a second click adds nothing");
  const bad = await upcoming(req("/api/upcoming-tournaments", { method: "POST", slug, token: session.access_token, body: { ...event, eventId: "x'); drop" } }));
  const badBody = await bad.json();
  assert.equal(badBody.tournament.eventId, undefined, "a junk event id is not stored");

  const list = (await (await upcoming(req("/api/upcoming-tournaments", { slug }))).json()).upcoming;
  const mine = list.filter((t) => t.eventId === "hjgt:33022");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].tour, "HJGT");
  assert.equal(mine[0].tier, 2);
  assert.equal(mine[0].endDate, "2027-12-27");
});
