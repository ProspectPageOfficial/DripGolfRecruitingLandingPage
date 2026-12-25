/**
 * data/event-sources.js — the junior tours behind "Build your schedule".
 *
 * TOURS is the list families see: every tour the site knows about, with the
 * states it plays in. Tours with a `source` have their schedule read every
 * night by netlify/functions/tour-events.mjs (_lib/event-jobs.mjs), and their
 * events can be added to a golfer's Upcoming Schedule with one click. The rest
 * have no schedule the site can read yet, so they show as a link to where
 * their schedule lives; when a reader is written for one, give it a `source`.
 *
 * The parsers live here, not in the job, so the Node tests can run them on
 * fixtures without the network (same split as data/dripgolf.js). Every one
 * returns events in one shape:
 *
 *   { id: "ajga:2027001", tour: "ajga", name, start: "2027-01-07",
 *     end: "2027-01-10", course, city: "Rio Grande", state: "PR",
 *     location: "Rio Grande, PR", url, kind?: "Qualifier", status?: "Full" }
 *
 * A page that cannot be read gives [] -- the job then keeps the last good
 * copy instead of blanking a tour's schedule.
 */

/** Look something up on the web: for tours whose schedule page is not known. */
const search = (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

/**
 * The tours. `states` empty = national. `parent` groups sub-series under a
 * tour (AJGA Qualifiers are AJGA events of kind "Qualifier").
 * `verify` marks a tour the list asked to confirm is still running.
 */
export const TOURS = Object.freeze([
  // ---- National and multi-state (schedules read automatically) ----
  { id: "ajga",   name: "AJGA",                          states: [], source: "ajga",   url: "https://www.ajga.org/schedule" },
  // Arnold Palmer Junior Golf Tour: takes over from the Hurricane Junior Golf Tour from 2027.
  { id: "apjgt",  name: "Arnold Palmer Junior Golf Tour", short: "APJGT", states: [], source: "apjgt", url: "https://apjgt.com/tournaments" },
  { id: "dgt",    name: "Drip Golf Tour",                short: "DGT",  states: [], source: "dgt",    url: "https://www.dripgolftour.com/schedule" },
  { id: "uskids", name: "U.S. Kids Golf Local Tours",    states: [], source: "uskids", url: "https://tournaments.uskidsgolf.com/tournaments/local" },
  { id: "tjgt",   name: "Texas Junior Golf Tour",        short: "TJGT", states: ["TX"], source: "shotstat", url: "https://tournaments.tjgt.com/tournament" },
  { id: "fjt",    name: "Florida Junior Tour (FJT)",     short: "FJT",  states: ["FL"], source: "fjt", url: "https://www.fsga.org/TournamentCategory/EnterList/0eca5fff-9b07-45ad-87cd-d7bbc566424a" },

  // ---- National and multi-state (link to the tour's schedule) ----
  { id: "uskids-teen-series", name: "U.S. Kids Golf Teen Series",       states: [], url: "https://tournaments.uskidsgolf.com/tournaments/teen-series" },
  { id: "uskids-regionals", name: "U.S. Kids Golf Regionals",            states: [], url: "https://tournaments.uskidsgolf.com/tournaments/regionals" },
  { id: "uskids-world",     name: "U.S. Kids Golf World Championship",   states: [], url: "https://tournaments.uskidsgolf.com/tournaments/world/find-tournament/517536/world-championship-2026" },
  { id: "uskids-teen",      name: "U.S. Kids Golf Teen World Championship", states: [], url: "https://tournaments.uskidsgolf.com/tournaments/world-teen/find-tournament/517597/world-teen-championship-2026" },
  { id: "golfweek",         name: "Golfweek Junior Tour",                states: [], url: "https://www.golfweekjuniortour.com" },
  { id: "fcg",              name: "Future Champions Golf (FCG)",         states: [], url: "https://www.futurechampionsgolf.com" },
  { id: "sjgt",             name: "Southeastern Junior Golf Tour (SJGT)", states: ["GA", "AL", "FL", "SC", "TN"], url: "https://sjgt.bluegolf.com/bluegolf/sjgt27/schedule/index.htm" },
  { id: "uajt",             name: "Under Armour Junior Tour",            states: [], url: "https://uagolftour.sportngin.com/" },

  // ---- Tennessee ----
  { id: "sneds",       name: "Sneds Tour – Tennessee Junior Golf", states: ["TN"], url: "https://tngolf.org/sneds-tour" },
  { id: "uajt-memphis", name: "Under Armour Junior Tour – Memphis", states: ["TN"], url: "https://uagolftour.sportngin.com/" },
  { id: "uajt-jackson", name: "Under Armour Junior Tour – Jackson", states: ["TN"], url: "https://uagolftour.sportngin.com/" },

  // ---- Virginia ----
  { id: "vsga",  name: "Virginia State Golf Association Junior Golf Circuit", states: ["VA"], url: search("VSGA Junior Golf Circuit schedule") },
  { id: "mapga", name: "Middle Atlantic PGA Junior Tour", states: ["VA", "MD"], url: search("Middle Atlantic PGA Junior Tour schedule") },

  // ---- North Carolina and South Carolina ----
  { id: "tyga",  name: "Tarheel Youth Golf Association (TYGA)", states: ["NC"], url: "https://www.tygajuniorgolf.org" },
  { id: "cga",   name: "Carolinas Golf Association (CGA)", states: ["NC", "SC"], url: "https://www.carolinasgolf.org/tournaments" },
  { id: "cpga",  name: "Carolinas PGA Junior Golf", states: ["NC", "SC"], url: "https://carolinas.pga.com/youth/" },
  { id: "winternational", name: "Winternational Junior Series at Pinehurst", states: ["NC"], url: search("Winternational Junior Series Pinehurst schedule") },
  { id: "scjga", name: "South Carolina Junior Golf Association (SCJGA)", states: ["SC"], url: "https://www.scjga.org" },
  { id: "lowcountry", name: "Lowcountry Junior Golf Tour", states: ["SC"], url: search("Lowcountry Junior Golf Tour schedule") },

  // ---- Maryland ----
  { id: "uajt-wmd", name: "Under Armour Junior Tour – Western Maryland", states: ["MD"], url: "https://uagolftour.sportngin.com/" },
  { id: "uajt-esmd", name: "Under Armour Junior Tour – Eastern Shore", states: ["MD"], url: "https://uagolftour.sportngin.com/" },

  // ---- Ohio ----
  { id: "nopga", name: "Northern Ohio PGA Junior Tour", states: ["OH"], url: search("Northern Ohio PGA Junior Tour schedule") },
  { id: "sopga", name: "Southern Ohio PGA Junior Tour", states: ["OH"], url: search("Southern Ohio PGA Junior Tour schedule") },
  { id: "buckeye", name: "Buckeye Junior Golf Tour", states: ["OH"], verify: true, url: search("Buckeye Junior Golf Tour schedule") },
  { id: "toledo", name: "Toledo Junior Golf Association", states: ["OH"], verify: true, url: search("Toledo Junior Golf Association schedule") },

  // ---- Florida ----
  { id: "fsga",  name: "Florida State Golf Association (FSGA)", states: ["FL"], url: "https://www.fsga.org" },
  { id: "sfpga", name: "South Florida PGA Junior Tour", states: ["FL"], url: search("South Florida PGA Junior Tour schedule") },
  { id: "nfjgf", name: "North Florida Junior Golf Foundation", states: ["FL"], url: search("North Florida Junior Golf Tour schedule") },

  // ---- Texas ----
  { id: "ljt",   name: "Legends Junior Tour (LJT)", states: ["TX"], url: "https://txga.org/ljt-landing/" },
  { id: "ntpga", name: "Northern Texas PGA Junior Tour", states: ["TX"], url: "https://juniorgolfnavigator.ai/tours/ntpga-junior-tour" },
  { id: "stpga", name: "Southern Texas PGA Junior Tour", states: ["TX"], url: search("Southern Texas PGA Junior Tour schedule") },

  // ---- Georgia ----
  { id: "gapga",  name: "Georgia PGA Junior Tour", states: ["GA"], url: "https://gapgajr.bluegolf.com/bluegolf/gapgajr27/schedule/index.htm" },
  { id: "gsga",   name: "Georgia State Golf Association Junior Tour", states: ["GA"], url: "https://www.gsga.org/junior-tour" },

  // ---- California ----
  { id: "cjg",    name: "California Junior Golf", states: ["CA"], url: "https://www.calijuniorgolf.com" },
  { id: "jganc",  name: "Junior Golf Association of Northern California (JGANC)", states: ["CA"], url: "https://juniorgolfnavigator.ai/tours/jganc" },

  // ---- Arizona ----
  { id: "jgaa",   name: "Junior Golf Association of Arizona (JGAA)", states: ["AZ"], url: "https://jgaa.org/" },

  // ---- Pennsylvania ----
  { id: "ppga",    name: "Philadelphia PGA Junior Tour", states: ["PA"], url: search("Philadelphia PGA Junior Tour schedule") },
  { id: "isalys",  name: "Tri-State PGA Isaly's Junior Golf Tour", states: ["PA"], url: search("Tri-State PGA Isaly's Junior Golf Tour schedule") },
  { id: "wpga",    name: "Western Pennsylvania Golf Association", states: ["PA"], url: search("Western Pennsylvania Golf Association junior schedule") },
  { id: "paga",    name: "Pennsylvania Golf Association", states: ["PA"], url: search("Pennsylvania Golf Association junior schedule") },
  { id: "gap",     name: "GAP Lawler Junior Tour", states: ["PA"], url: search("GAP Lawler Junior Tour schedule") },
  { id: "lancaster", name: "Lancaster County Junior Golf Tour", states: ["PA"], url: search("Lancaster County Junior Golf Tour schedule") },
  { id: "legacy",  name: "Legacy Elite Junior Golf Tour", states: ["PA"], url: search("Legacy Elite Junior Golf Tour schedule") },
]);

export const tourById = (id) => TOURS.find((t) => t.id === id) || null;

/** Shotstat-run tour sites (TJGT). `tourId` would use the JSON feed. */
export const SHOTSTAT = Object.freeze({
  tjgt:  { origin: "https://tournaments.tjgt.com" },
});
export const shotstatJsonUrl = ({ origin, tourId }) =>
  `${origin}/Tournament/GetScheduleJson?tourId=${tourId}&categoryId=0&stateId=0&tourSeasonId=0&miles=0&zipcode=null`;
export const shotstatPageUrl = ({ origin }) => `${origin}/tournament`;

export const AJGA_ORIGIN = "https://www.ajga.org";
export const ajgaScheduleUrl = (year, pageKey = "", n = 1) =>
  `${AJGA_ORIGIN}/schedule/${year}${pageKey && n > 1 ? `?${encodeURIComponent(pageKey)}=${n}` : ""}`;

export const DGT_SCHEDULE = "https://www.dripgolftour.com/schedule";

export const APJGT_ORIGIN = "https://apjgt.com";
export const apjgtPageUrl = (n = 1) => `${APJGT_ORIGIN}/tournaments${n > 1 ? `?page=${n}` : ""}`;

export const FSGA_ORIGIN = "https://www.fsga.org";
export const fjtScheduleUrl = (year) => `${FSGA_ORIGIN}/TournamentCategory/EnterList/0eca5fff-9b07-45ad-87cd-d7bbc566424a?year=${year}`;

export const USKIDS_ORIGIN = "https://tournaments.uskidsgolf.com";
export const USKIDS_INDEXES = Object.freeze(["us-winter-local-tours", "us-spring-local-tours", "us-fall-local-tours"]
  .map((s) => `${USKIDS_ORIGIN}/tournaments/local-tours/find-local-tour/${s}`));

/* ------------------------------------------------------------------ helpers */

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", ndash: "–", mdash: "—" };
export const decode = (s) => String(s ?? "")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z#0-9]+);/gi, (m, e) => ENTITIES[e.toLowerCase()] ?? m);
const text = (s) => decode(String(s ?? "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export const STATE_NAMES = Object.freeze({
  ALABAMA: "AL", ALASKA: "AK", ARIZONA: "AZ", ARKANSAS: "AR", CALIFORNIA: "CA", COLORADO: "CO", CONNECTICUT: "CT",
  DELAWARE: "DE", "DISTRICT OF COLUMBIA": "DC", FLORIDA: "FL", GEORGIA: "GA", HAWAII: "HI", IDAHO: "ID", ILLINOIS: "IL",
  INDIANA: "IN", IOWA: "IA", KANSAS: "KS", KENTUCKY: "KY", LOUISIANA: "LA", MAINE: "ME", MARYLAND: "MD",
  MASSACHUSETTS: "MA", MICHIGAN: "MI", MINNESOTA: "MN", MISSISSIPPI: "MS", MISSOURI: "MO", MONTANA: "MT",
  NEBRASKA: "NE", NEVADA: "NV", "NEW HAMPSHIRE": "NH", "NEW JERSEY": "NJ", "NEW MEXICO": "NM", "NEW YORK": "NY",
  "NORTH CAROLINA": "NC", "NORTH DAKOTA": "ND", OHIO: "OH", OKLAHOMA: "OK", OREGON: "OR", PENNSYLVANIA: "PA",
  "PUERTO RICO": "PR", "RHODE ISLAND": "RI", "SOUTH CAROLINA": "SC", "SOUTH DAKOTA": "SD", TENNESSEE: "TN",
  TEXAS: "TX", UTAH: "UT", VERMONT: "VT", VIRGINIA: "VA", WASHINGTON: "WA", "WEST VIRGINIA": "WV",
  WISCONSIN: "WI", WYOMING: "WY",
});
const STATE_CODES = new Set(Object.values(STATE_NAMES));

/** "Southern Pines, NC" -> { city, state }; a non-US place keeps only `location`. */
export function place(loc) {
  const location = text(loc).replace(/\s*,\s*/g, ", ");
  const m = location.match(/^(.*?),\s*([A-Z]{2})$/);
  return m && STATE_CODES.has(m[2]) ? { city: m[1], state: m[2], location } : { city: "", state: "", location };
}

/** Only http(s) links leave a parser. */
function absUrl(href, origin) {
  try {
    const u = new URL(decode(href), origin);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch { return ""; }
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthNo = (name) => {
  const i = MONTHS.findIndex((m) => m.startsWith(String(name).toLowerCase().slice(0, 3)));
  return i < 0 ? 0 : i + 1;
};

/**
 * "December 28 - 29" / "January 30 - February 1" with no year -> ISO start and
 * end, in the first year that puts the event no more than a week in the past.
 */
export function yearlessRange(label, today) {
  const m = text(label).match(/^([A-Za-z]+)\.?\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Za-z]+)\.?\s+)?(\d{1,2}))?/);
  if (!m || !monthNo(m[1])) return null;
  const sm = monthNo(m[1]); const sd = Number(m[2]);
  const em = m[3] ? monthNo(m[3]) : sm; const ed = Number(m[4] || m[2]);
  if (!em) return null;
  const [ty] = today.split("-").map(Number);
  for (const y of [ty - 1, ty, ty + 1]) {
    const start = iso(y, sm, sd);
    const end = iso(em < sm ? y + 1 : y, em, ed);
    if (addDays(end, 7) >= today) return { start, end };
  }
  return null;
}

export function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "/Date(1798261200000)/" -> the Eastern calendar day. */
export function msDate(v) {
  const ms = Number(String(v ?? "").match(/-?\d+/)?.[0]);
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(ms));
}

/* ---------------------------------------------------------- Drip Golf Tour */

/** The tour's /schedule page. Each card's data-search carries full dates. */
export function parseDripSchedule(page) {
  const out = [];
  for (const card of String(page).split(/<div class="schedule__card"/).slice(1)) {
    const link = card.match(/class="schedule__name-link" href="(\/tournament\/(\d{1,9})[^"]*)">([\s\S]*?)<\/a>/);
    const dates = [...(card.match(/data-search="([^"]*)"/)?.[1] || "").matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)]
      .map((d) => iso(d[3], d[1], d[2])).sort();
    if (!link || !dates.length) continue;
    const pl = place(card.match(/class="schedule__location">([^<]*)</)?.[1]);
    out.push({
      id: `dgt:${link[2]}`, tour: "dgt", name: text(link[3]),
      start: dates[0], end: dates[dates.length - 1],
      course: text(card.match(/class="schedule__course">([^<]*)</)?.[1]),
      ...pl,
      url: absUrl(link[1], "https://www.dripgolftour.com"),
      kind: text(card.match(/class="schedule__category">([^<]*)</)?.[1]),
      status: text(card.match(/class="schedule__status[^"]*">([^<]*)</)?.[1]),
    });
  }
  return out;
}

/* -------------------------------------------------------------------- AJGA */

const AJGA_KINDS = { o: "Open", i: "Invitational", q: "Qualifier", p: "Preview", j: "Junior All-Star", s: "Senior" };

/** One page of ajga.org/schedule/<year>. */
export function parseAjgaSchedule(page) {
  const out = [];
  for (const row of String(page).split(/<tr class="ScheduleRow"/).slice(1)) {
    const body = row.split("</tr>")[0];
    const start = body.match(/range-start="(\d{4}-\d{2}-\d{2})"/)?.[1];
    const end = body.match(/range-end="(\d{4}-\d{2}-\d{2})"/)?.[1] || start;
    // A qualifier is its tournament's id plus "q" (2027006q): keep the letter,
    // or the qualifier and the tournament would share one id.
    const link = body.match(/<div class="ScheduleRow-title">\s*<a[^>]*href="([^"]*\/tournaments\/(\d{4,9}[a-z]?)\b[^"]*)"[^>]*>([\s\S]*?)<\/a>/);
    if (!start || !link || !text(link[3])) continue;
    const kind = AJGA_KINDS[body.match(/data-icon="icon-letter-([a-z])"/)?.[1]] || "";
    out.push({
      id: `ajga:${link[2]}`, tour: "ajga", name: text(link[3]), start, end,
      course: text(body.match(/<div class="ScheduleRow-description">([\s\S]*?)<\/div>/)?.[1]),
      ...place(body.match(/<td class="ScheduleRow-location">([\s\S]*?)<\/td>/)?.[1]),
      url: absUrl(link[1], AJGA_ORIGIN), kind,
    });
  }
  return out;
}

/** The "Load More" link's paging key, or "" on the last page. */
export const ajgaPageKey = (page) =>
  String(page).match(/data-load-more[^>]*data-query="([^"]+)"/)?.[1]
  || String(page).match(/data-query="([^"]+)"[^>]*data-load-more/)?.[1] || "";

/* ---------------------------------------------------------------- Shotstat */

/** A Shotstat tour's GetScheduleJson feed (HJGT). */
export function parseShotstatJson(body, tour, origin) {
  const list = Array.isArray(body?.Upcoming) ? body.Upcoming : [];
  const out = [];
  for (const t of list) {
    const id = Number(t?.TournamentID);
    const start = msDate(t?.StartDate);
    if (!id || !start || !t?.TournamentName) continue;
    out.push({
      id: `${tour}:${id}`, tour, name: decode(String(t.TournamentName)).trim(),
      start, end: msDate(t.EndDate) || start,
      course: (Array.isArray(t.Courses) ? t.Courses : []).map((c) => decode(String(c))).join(" / "),
      ...place(t.CityState),
      url: absUrl(`/Tournament/TournamentDetails?TID=${id}`, origin),
      kind: decode(String(t.CategoryName || "")).trim(),
      status: decode(String(t?.RegistrationNotice?.RegNoticeTableView || "")).trim(),
      ...(typeof t?.RegistrationNotice?.AllowRegistration === "boolean" && { regOpen: t.RegistrationNotice.AllowRegistration }),
      // Ranked by the AJGA = awards Performance Based Entry stars.
      stars: (Array.isArray(t.RankedBy) ? t.RankedBy : []).some((r) => /^AJGA/i.test(String(r?.RankingAbbreviation || r?.RankedByDisplay || ""))),
    });
  }
  return out;
}

/** A Shotstat tour's /tournament page when the rows come in the HTML (TJGT). */
export function parseShotstatHtml(page, tour, origin, today) {
  const out = [];
  for (const row of String(page).split(/<tr class="upcomingrow/).slice(1)) {
    const body = row.split("</tr>")[0];
    const tid = body.match(/TID=(\d{1,9})/)?.[1];
    const when = yearlessRange(body.match(/class="upcomdatedisplay[^"]*">\s*([^<]*)/)?.[1], today);
    const name = text(body.match(/class="upcomingtnmtdate upcomtnmtname">([^<]*)/)?.[1]);
    if (!tid || !when || !name) continue;
    out.push({
      id: `${tour}:${tid}`, tour, name, ...when,
      // The course div has no other class; its siblings (weekdays, "Ranked By") do.
      course: text(body.match(/class="upcomingtnmtcitystate">([\s\S]*?)<\/div>/)?.[1]).replace(/\s*\|\s*/g, " / "),
      ...place(body.match(/class="upcomtnmtmobile citystate">([^<]*)</)?.[1]),
      url: absUrl(`/Tournament/TournamentDetails?TID=${tid}`, origin),
      kind: text(body.match(/class="upcomseriestext">([^<]*)</i)?.[1]),
      status: text(body.match(/class="tnmtregnotice[^"]*">([\s\S]*?)<\/div>/i)?.[1]),
      stars: /\bAJGA\b/.test(text(body.match(/class="upcomingrankedby">([\s\S]*?)<\/div>/i)?.[1])),
    });
  }
  return out;
}

/* ----------------------------------------------------- Arnold Palmer (APJGT) */

/** "Jan 2-3, 2027", "Jan 30-Feb 1, 2027" or "Mar 27, 2027" -> { start, end }. */
export function labelRange(label) {
  const m = text(label).match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2}))?,\s*(\d{4})/);
  if (!m || !monthNo(m[1])) return null;
  const y = Number(m[5]); const sm = monthNo(m[1]); const em = m[3] ? monthNo(m[3]) : sm;
  if (!em) return null;
  return { start: iso(em < sm ? y - 1 : y, sm, m[2]), end: iso(y, em, m[4] || m[2]) };
}

/** One page of apjgt.com/tournaments (50 events a page, ?page=2...). */
export function parseApjgtPage(page) {
  const out = [];
  for (const art of String(page).split(/<article class="ap-sched-ev/).slice(1)) {
    const body = art.split("</article>")[0];
    const link = body.match(/class="ap-sched-name" href="(\/tournaments\/([a-z0-9-]{1,120}))"[^>]*>([\s\S]*?)<\/a>/);
    const when = labelRange(body.match(/class="sr-only">([^<]*)</)?.[1]);
    if (!link || !when) continue;
    const meta = text(body.match(/class="ap-meta">([\s\S]*?)<\/span>\s*<span class="ap-sched-season/)?.[1]
      || body.match(/class="ap-meta">([\s\S]*?)<\/span><\/span>/)?.[1]);
    // "Jekyll Island Golf Club, Jekyll Island, GA. 36 holes, 2 days"
    const holes = Number(meta.match(/(\d{1,2})\s*holes/i)?.[1]) || 0;
    const where = meta.replace(/\.\s*\d{1,2}\s*holes[\s\S]*$/i, "").trim();
    const parts = where.split(/\s*,\s*/);
    const pl = parts.length >= 3 ? place(parts.slice(-2).join(", ")) : place(where);
    const regState = body.match(/class="ap-sched-closes[^"]*"[^>]*data-state="([a-z_]+)"/)?.[1] || "";
    // The tour's own registration page (sign-in there) when registration is open.
    const register = body.match(/class="ap-btn ap-btn-reg[^"]*" href="(\/portal\/register\/[0-9a-f-]{36})"/i)?.[1];
    const regDay = body.match(/class="ap-sched-closes-pill[^"]*"[^>]*dateTime="(\d{4}-\d{2}-\d{2})"/i)?.[1] || "";
    // The registration badge: "Registration open", "Registration closed", "Full"...
    const badge = text(body.match(/class="ap-badge ap-badge-(?!type|college)[a-z-]+"[^>]*>((?:<span[^>]*><\/span>)?[^<]*)/)?.[1]);
    const mdY = (d) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}/${d.slice(0, 4)}` : "");
    const status = /full/i.test(badge) ? "Full"
      : /wait/i.test(badge) ? "Waitlist"
      : regState === "open" ? (regDay ? `Closes ${mdY(regDay)}` : "Open")
      : regState === "opens" ? (regDay ? `Opens ${mdY(regDay)}` : "Not open yet")
      : regState === "closed" ? "Registration Closed" : badge;
    out.push({
      id: `apjgt:${link[2]}`, tour: "apjgt", name: text(link[3]), ...when,
      course: parts.length >= 3 ? parts.slice(0, -2).join(", ") : "",
      ...pl,
      url: absUrl(link[1], APJGT_ORIGIN),
      kind: text(body.match(/class="ap-badge ap-badge-type">([^<]*)</)?.[1]),
      status, ...(holes && { holes }),
      ...(register && { registerUrl: absUrl(register, APJGT_ORIGIN) }),
      stars: /data-testid="ranking-badge-ajga"/.test(body),
    });
  }
  return out;
}

/** apjgt.com shows how many events there are in all ("114 tournaments"). */
export const apjgtTotal = (page) => Number(String(page).match(/class="ap-sched-count[^"]*"[^>]*>(\d{1,4})/)?.[1]) || 0;

/* ------------------------------------------------- Florida Junior Tour (FSGA) */

/** The FSGA's FJT "Enter a Tournament" list for one year. */
export function parseFjtSchedule(page, year, today = "") {
  const out = [];
  const list = String(page).split('<div class="striped-rows">')[1] || "";
  for (const row of list.split('<div class="row">').slice(1)) {
    const link = row.match(/class="enterlistTitle"><a href="(\/Tournament\/Details\/([0-9a-f-]{36}))">([\s\S]*?)<\/a>/i);
    const dates = row.match(/<h5>\s*([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Za-z]{3,9})\.?\s+)?(\d{1,2}))?\s*<\/h5>/);
    if (!link || !dates || !monthNo(dates[1])) continue;
    const sm = monthNo(dates[1]); const em = dates[3] ? monthNo(dates[3]) : sm;
    const start = iso(year, sm, dates[2]);
    const end = iso(em < sm ? year + 1 : year, em, dates[4] || dates[2]);
    const closes = row.match(/Entries Close:\s*([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
    const closeDay = closes && monthNo(closes[1]) ? iso(closes[3], monthNo(closes[1]), closes[2]) : "";
    const button = text(row.match(/min-w-btn"[^>]*>([^<]*)</)?.[1]);
    const status = /^enter/i.test(button)
      ? (/late/i.test(button) ? "Open (late entry)" : closeDay ? `Closes ${Number(closeDay.slice(5, 7))}/${Number(closeDay.slice(8, 10))}/${closeDay.slice(0, 4)}` : "Open")
      : closeDay && today && closeDay < today ? "Registration Closed" : "Not open yet";
    // "Skyview at Terra Vista, Hernando, FL" or "Bobby Jones Golf Club - Sarasota, FL"
    const where = text(row.match(/<\/h5>\s*([^<]*?)\s*<div class="tournament-options-menu"/)?.[1])
      .replace(/\s+-\s+([^,]+),\s*([A-Z]{2})$/, ", $1, $2");
    const parts = where.split(/\s*,\s*/);
    const name = text(link[3]);
    out.push({
      id: `fjt:${link[2]}`, tour: "fjt", name, start, end,
      course: parts.length >= 3 ? parts.slice(0, -2).join(", ") : "",
      ...place(parts.slice(-2).join(", ")),
      url: absUrl(link[1], FSGA_ORIGIN),
      kind: /exempt only/i.test(name) ? "Exempt only" : /\(\d{1,2}-\d{1,2}\)/.test(name) ? "Open" : "",
      status,
    });
  }
  return out;
}

/* ----------------------------------------------------------- U.S. Kids Golf */

/** A season's "find a local tour" page -> [{ url, name, state }]. */
export function parseUsKidsIndex(page) {
  const out = [];
  let state = "";
  for (const row of String(page).split(/<tr[\s>]/).slice(1)) {
    const cells = row.split("</tr>")[0].split(/<td[^>]*>/).slice(1).map((c) => c.split("</td>")[0]);
    if (!cells.length) continue;
    const lead = text(cells[0]).toUpperCase();
    if (STATE_NAMES[lead]) state = STATE_NAMES[lead];
    const link = row.match(/href="(\/tournaments\/local\/find-local-tour\/(\d{1,9})\/[^"]*)"[^>]*>([^<]*)</);
    if (!link || !state) continue;
    if (!out.some((t) => t.id === link[2])) {
      out.push({ id: link[2], url: absUrl(link[1], USKIDS_ORIGIN), name: text(link[3]), state });
    }
  }
  return out;
}

/** One local tour's page -> its dated, not-yet-played events. */
export function parseUsKidsTour(page, tourInfo) {
  const out = [];
  const title = text(String(page).match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1]) || `${tourInfo.name} Local Tour`;
  for (const row of String(page).split(/<tr class="/).slice(1)) {
    if (/^[^"]*event-complete/.test(row)) continue;
    const link = row.match(/href="(\/tournaments\/local\/find-tournament\/(\d{1,9})\/[^"]*)"[^>]*>([^<]*)</);
    const d = row.match(/class="friendly-date">\s*([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2}),\s*(\d{4})/);
    if (!link || !d || !monthNo(d[1])) continue;
    const day = iso(d[3], monthNo(d[1]), d[2]);
    const course = text(link[3]);
    // Registration window: data-value is two Unix times run together (opens, closes).
    const win = row.match(/event-reg-date">\s*<span data-value="(\d{10})(\d{10})"/);
    const eastern = (sec) => msDate(`/Date(${Number(sec) * 1000})/`);
    out.push({
      id: `uskids:${link[2]}`, tour: "uskids",
      name: `${title} – ${course}`,
      start: day, end: day, course,
      city: "", state: tourInfo.state, location: `${tourInfo.name}, ${tourInfo.state}`.replace(/,\s*([A-Z]{2}),\s*\1$/, ", $1"),
      url: absUrl(link[1], USKIDS_ORIGIN),
      kind: /championship/i.test(course) ? "Tour Championship" : "Local Tour",
      ...(win && { regStart: eastern(win[1]), regEnd: eastern(win[2]) }),
    });
  }
  return out;
}

/* ----------------------------------------------------------- registration */

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "12/28/2026" or "2026-12-28" -> "Dec 28"; anything else as it came. */
const shortDay = (s) => {
  let m = String(s).match(/(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?/);
  if (m) return `${SHORT_MONTHS[Number(m[1]) - 1] || m[1]} ${Number(m[2])}`;
  m = String(s).match(/\d{4}-(\d{2})-(\d{2})/);
  return m ? `${SHORT_MONTHS[Number(m[1]) - 1]} ${Number(m[2])}` : String(s).trim();
};

/**
 * Where an event's registration stands, from what its tour shows:
 *   { state: "open" | "soon" | "closed" | "full" | "waitlist" | "", note }
 * note is "Closes Dec 28" or "Opens Feb 1" when the tour gives a date.
 * "" when the tour says nothing (AJGA's schedule doesn't).
 */
export function registration(e, today = "") {
  if (!e) return { state: "", note: "" };
  if (e.regStart && e.regEnd && today) {
    if (today < e.regStart) return { state: "soon", note: `Opens ${shortDay(e.regStart)}` };
    if (today > e.regEnd) return { state: "closed", note: "" };
    return { state: "open", note: `Closes ${shortDay(e.regEnd)}` };
  }
  const s = String(e.status || "").trim();
  const low = s.toLowerCase();
  if (/full/.test(low)) return { state: "full", note: "" };
  if (/wait/.test(low)) return { state: "waitlist", note: "" };
  if (/closed|qualifying players only|invitation only/.test(low)) return { state: "closed", note: "" };
  if (/not open yet/.test(low)) return { state: "soon", note: "" };
  if (/^open \(late entry\)$/.test(low)) return { state: "open", note: "Late entry" };
  if (/^opens?\b/.test(low) && low !== "open") return { state: "soon", note: `Opens ${shortDay(s.replace(/^opens?\s*/i, ""))}` };
  if (/^closes?\b/.test(low)) return { state: "open", note: `Closes ${shortDay(s.replace(/^closes?\s*/i, ""))}` };
  if (low === "open" || /registration open|register now/.test(low) || e.regOpen === true) return { state: "open", note: "" };
  if (e.regOpen === false) return { state: "closed", note: "" };
  return { state: "", note: "" };
}

/* ------------------------------------------------------------------ tiers */

/**
 * The tiering key families see on the dashboard and when adding an event.
 */
export const TIERS = Object.freeze([
  { tier: 1, label: "Tier One",   text: "Single Day 9 or 18 Hole 1-day Event. Events can be qualifiers for larger event or developmental programs" },
  { tier: 2, label: "Tier Two",   text: "36 Hole Events with Competitive Fields with No AJGA Stars awarded or Stars are Pending (Recommended That You Check the Current Field Size Before Registering)" },
  { tier: 3, label: "Tier Three", text: "36 Hole Events with Highly Competitive Fields. AJGA Stars have already been awarded" },
  { tier: 4, label: "Tier Four",  text: "Elite 36- or 54-Hole events featuring elite national competition. Entrance into these events is through invitation or a qualification process" },
]);

const daysLong = (e) => {
  if (!e?.start) return 0;
  const end = e.end && e.end >= e.start ? e.end : e.start;
  return Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${e.start}T12:00:00Z`)) / 86_400_000) + 1;
};

/** Rounds: from the holes when the tour gives them (APJGT), else one round a day. */
const roundsOf = (e) => (Number(e?.holes) >= 9 ? Math.max(1, Math.round(Number(e.holes) / 18)) : daysLong(e));

/** Entry by invitation or by qualifying, as the event's name or type says. */
const ELITE_ENTRY = /invitational|invitation only|by invitation|tournament of champions|qualifying players only|exempt only|national championship/i;

/**
 * An event's tier, worked out from what its tour publishes: how many rounds
 * it plays, whether the AJGA ranks it (awards stars), and whether entry is by
 * invitation or qualifying. 0 when there is not enough to tell.
 *
 *   AJGA's own events: Qualifier 1 (a qualifier for a larger event);
 *   everything else 4 (elite national fields, entry by Performance Based
 *   Entry or qualifying).
 *   Everyone else: 1 round -> 1; invitation / qualifying entry -> 4;
 *   54 holes with AJGA stars -> 4; 36 holes with stars -> 3; otherwise 2.
 */
export function eventTier(e) {
  if (!e) return 0;
  if (e.tour === "ajga") return /qualifier/i.test(`${e.kind} ${e.name}`) ? 1 : 4;
  const rounds = roundsOf(e);
  if (!rounds) return 0;
  if (rounds === 1) return 1;
  if (ELITE_ENTRY.test(`${e.name} ${e.kind || ""} ${e.status || ""}`)) return 4;
  if (e.stars) return rounds >= 3 ? 4 : 3;
  return 2;
}

/* ------------------------------------------------------------ for the page */

/** Upcoming (not finished before `today`), soonest first, one per id. */
export function upcomingOnly(events, today) {
  const seen = new Set();
  return events
    .filter((e) => e && e.id && (e.end || e.start) >= today && !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name));
}

/** The state a golfer's hometown ("Apex, NC") is in, or "". */
export const homeState = (hometown) => {
  const s = String(hometown ?? "").match(/,\s*([A-Za-z]{2})\s*$/)?.[1]?.toUpperCase() || "";
  return STATE_CODES.has(s) ? s : "";
};

/**
 * Tours whose events families travel to from anywhere. U.S. Kids Golf Local
 * Tours are national as a program but each tour is local, so they are not.
 */
export const NATIONAL_TOURS = new Set(TOURS.filter((t) => t.source && !t.states.length && t.id !== "uskids").map((t) => t.id));

/**
 * The events a family sees: those in `state` (every state when ""), plus,
 * with `national`, every event of a national tour wherever it is played.
 * `tour` and the words of `q` narrow it further.
 */
export function filterEvents(events, { state = "", national = false, tour = "", q = "", tier = 0, openOnly = false, today = "" } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return events.filter((e) =>
    (!tour || e.tour === tour)
    && (!openOnly || registration(e, today).state === "open")
    && (!tier || eventTier(e) === Number(tier))
    && (!state || e.state === state || (national && NATIONAL_TOURS.has(e.tour)))
    && words.every((w) => `${e.name} ${e.course} ${e.location}`.toLowerCase().includes(w)));
}

/** Tours with no readable schedule that play in `state` (or national ones). */
export const linkTours = (state = "") =>
  TOURS.filter((t) => !t.source && (!t.states.length || !state || t.states.includes(state)));
