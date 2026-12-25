/**
 * views/schedule.js — "Build your schedule", on the dashboard.
 *
 * Lists the upcoming junior tournaments the nightly job reads from the tours'
 * own schedules (/api/events, made by _lib/event-jobs.mjs). "Add to schedule"
 * puts one on the golfer's Upcoming Schedule (/api/upcoming-tournaments), the
 * same list the public golfer page shows, so coaches see it too.
 *
 * Starts on the golfer's home state plus the national tours; any state or
 * tour can be picked. Tours whose schedule the site can't read yet are listed
 * underneath as links to their own schedule pages.
 *
 * The example dashboard shows the list too, but nobody is signed in there, so
 * its buttons lead to sign-up instead of adding anything.
 */
import { html, raw, escapeHtml } from "../lib/dom.js";
import { TOURS, tourById, STATE_NAMES, filterEvents, linkTours, homeState, TIERS, eventTier, registration } from "../data/event-sources.js";
import { ownerFetch } from "../data/account.js";
import { SIGNUPS_FROZEN } from "../signups.js";

const PAGE = 30;
const STATES = Object.entries(STATE_NAMES)
  .map(([name, code]) => ({ code, name: name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) }))
  .sort((a, b) => a.name.localeCompare(b.name));
const tourLabel = (id) => { const t = tourById(id); return t?.short || t?.name || id; };

/** The section's frame; bindSchedule fills it. */
export const scheduleSection = (profile, { example = false } = {}) => {
  const state = homeState(profile?.hometown);
  return html`
  <div class="card stack" id="build-schedule" data-example="${example ? "1" : ""}">
    <div>
      <span class="eyebrow">Build your schedule</span>
      <h2 class="serif" style="font-size:1.6rem;margin:.45rem 0 .25rem">Upcoming tournaments</h2>
      <p class="muted" style="font-size:.88rem">
        ${example
          ? "Families add events here and they appear in the Upcoming Schedule on their page."
          : "Add an event and it joins the Upcoming Schedule on your page, where coaches can see it."}
      </p>
    </div>

    <div class="sched-filters">
      <div class="field">
        <label for="sched-state">State</label>
        <select id="sched-state">
          <option value="">All states</option>
          ${raw(STATES.map((s) => `<option value="${s.code}"${s.code === state ? " selected" : ""}>${escapeHtml(s.name)}</option>`).join(""))}
        </select>
      </div>
      <div class="field">
        <label for="sched-tour">Tour</label>
        <select id="sched-tour">
          <option value="">All tours</option>
          ${raw(TOURS.filter((t) => t.source).map((t) => `<option value="${t.id}">${escapeHtml(t.name)}</option>`).join(""))}
        </select>
      </div>
      <div class="field">
        <label for="sched-tier">Tier</label>
        <select id="sched-tier">
          <option value="">All tiers</option>
          ${raw(TIERS.map((t) => `<option value="${t.tier}">${t.label}</option>`).join(""))}
        </select>
      </div>
      <div class="field sched-search">
        <label for="sched-q">Search</label>
        <input id="sched-q" type="search" placeholder="Course, city or event" autocomplete="off">
      </div>
      <label class="sched-national sched-open-only">
        <input type="checkbox" id="sched-open">
        <span>Registration open only</span>
      </label>
      <label class="sched-national">
        <input type="checkbox" id="sched-national" checked>
        <span>Include national tours (AJGA, APJGT, Drip Golf Tour)</span>
      </label>
    </div>

    ${raw(tierKey())}

    <p class="sched-count muted" aria-live="polite"></p>
    <div class="sched-list"><p class="empty">Loading tournaments…</p></div>
    <div class="sched-more-wrap" hidden><button type="button" class="btn btn-sm btn-ghost sched-more">Show more</button></div>

    <div class="sched-links"></div>
    <p class="sched-updated muted"></p>
  </div>`;
};

/** The tier key: what each tier means. Shared with nothing else on purpose -- the golfer page has its own copy. */
export const tierKey = () => html`
  <details class="tier-key">
    <summary>Explanation of Tiers</summary>
    <dl>
      ${raw(TIERS.map((t) => `<div class="tier-key-row"><dt><span class="tier-badge tier-${t.tier}">${t.label}</span></dt><dd>${escapeHtml(t.text)}</dd></div>`).join(""))}
    </dl>
    <p class="muted">Tiers are worked out from each tour's schedule: how many rounds it plays, whether it awards AJGA stars, and whether entry is by invitation or qualifying.</p>
  </details>`;

const REG_LABELS = { open: "Registration open", soon: "Registration soon", closed: "Registration closed", full: "Full", waitlist: "Waitlist" };
/** Today on this device, "2026-12-23". */
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const tierBadge = (n) => (n ? `<span class="tier-badge tier-${n}" title="${escapeHtml(TIERS[n - 1].text)}">${TIERS[n - 1].label}</span>` : "");

/* ----------------------------------------------------------------- render */

const fmt = (day, opts) => new Date(`${day}T12:00:00`).toLocaleDateString(undefined, opts);
function dateLabel(e) {
  if (!e.end || e.end === e.start) return fmt(e.start, { month: "short", day: "numeric" });
  const sameMonth = e.start.slice(0, 7) === e.end.slice(0, 7);
  return `${fmt(e.start, { month: "short", day: "numeric" })}–${sameMonth ? Number(e.end.slice(8)) : fmt(e.end, { month: "short", day: "numeric" })}`;
}
const weekday = (e) => fmt(e.start, { weekday: "short" }) + (e.end && e.end !== e.start ? `–${fmt(e.end, { weekday: "short" })}` : "");

function rowHtml(e, added, example) {
  const meta = [tourLabel(e.tour), e.kind && e.kind !== tourLabel(e.tour) ? e.kind : "", e.course, e.location]
    .filter(Boolean).map((m) => `<span>${escapeHtml(m)}</span>`).join("");
  const reg = registration(e, today());
  const status = reg.state ? `<span class="reg reg-${reg.state}">${escapeHtml(REG_LABELS[reg.state])}${reg.note ? ` · ${escapeHtml(reg.note)}` : ""}</span>` : "";
  const action = example
    ? `<a class="btn btn-sm" href="${SIGNUPS_FROZEN ? "#/login" : "#/signup"}">Add to schedule</a>`
    : added
      ? `<button type="button" class="btn btn-sm btn-ghost sched-added" data-remove="${escapeHtml(added._id)}" aria-pressed="true" title="Remove from your schedule">✓ Added</button>`
      : `<button type="button" class="btn btn-sm" data-add="${escapeHtml(e.id)}">Add to schedule</button>`;
  return `
    <div class="sched-row" data-event="${escapeHtml(e.id)}">
      <div class="sched-date"><b>${escapeHtml(dateLabel(e))}</b><small>${escapeHtml(weekday(e))}</small></div>
      <div class="sched-body">
        <div class="sched-name">${tierBadge(eventTier(e))} ${escapeHtml(e.name)}</div>
        <div class="sched-meta">${meta}</div>
        ${status ? `<div class="sched-reg">${status}</div>` : ""}
      </div>
      <div class="sched-actions">
        ${action}
        ${e.url ? `<a class="sched-details${reg.state === "open" ? " is-register" : ""}" href="${escapeHtml(reg.state === "open" && e.registerUrl ? e.registerUrl : e.url)}" target="_blank" rel="noopener noreferrer"
            title="Opens ${escapeHtml(tourLabel(e.tour))}'s own page for this event">${reg.state === "open" ? `Register on ${escapeHtml(tourLabel(e.tour))}` : "Event page"} ↗</a>` : ""}
      </div>
    </div>`;
}

function listHtml(events, addedById, example, limit) {
  let month = "";
  const out = [];
  for (const e of events.slice(0, limit)) {
    const m = e.start.slice(0, 7);
    if (m !== month) {
      month = m;
      out.push(`<h3 class="sched-month">${escapeHtml(fmt(`${m}-01`, { month: "long", year: "numeric" }))}</h3>`);
    }
    out.push(rowHtml(e, addedById.get(e.id), example));
  }
  return out.join("");
}

/* ------------------------------------------------------------------- bind */

/** A signed-in golfer's Upcoming Schedule. */
export function accountSchedule(slug) {
  const api = "/api/upcoming-tournaments";
  return {
    async load() {
      const res = await fetch(api, { headers: { "X-Golfer": slug }, cache: "no-store" });
      const body = res.ok ? await res.json() : null;
      return Array.isArray(body?.upcoming) ? body.upcoming : [];
    },
    async add(e) {
      const res = await ownerFetch(slug, api, { method: "POST", body: {
        name: e.name, date: e.start, endDate: e.end || "", location: e.location || "", registrationUrl: e.url || "",
        notes: e.course || "",
        tour: tourLabel(e.tour), eventId: e.id, tier: eventTier(e) || "",
      } });
      return res.ok ? (await res.json()).tournament : null;
    },
    async remove(id) {
      const res = await ownerFetch(slug, `${api}?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      return res.ok;
    },
  };
}

/**
 * Wire the section. `schedule` is accountSchedule(slug), or null for the
 * example (read-only).
 */
export async function bindSchedule(root, { schedule = null, loadEvents = defaultLoad } = {}) {
  const card = root.querySelector("#build-schedule");
  if (!card) return;
  const example = card.dataset.example === "1";
  const $ = (s) => card.querySelector(s);
  const list = $(".sched-list");
  let limit = PAGE;

  const [data, mine] = await Promise.all([
    loadEvents().catch(() => ({ events: [] })),
    schedule ? schedule.load().catch(() => []) : [],
  ]);
  const events = Array.isArray(data?.events) ? data.events : [];
  const byId = new Map(events.map((e) => [e.id, e]));
  // Event id -> the golfer's saved entry, so a row can say "Added".
  const added = new Map(mine.filter((t) => t.eventId).map((t) => [t.eventId, t]));

  if (data?.updatedAt) {
    $(".sched-updated").textContent = `Schedules refresh every night from each tour's own site. Last read ${new Date(data.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}.`;
  }

  const render = () => {
    const state = $("#sched-state").value;
    const shown = filterEvents(events, {
      state, national: $("#sched-national").checked, tour: $("#sched-tour").value, q: $("#sched-q").value,
      tier: Number($("#sched-tier").value) || 0,
      openOnly: $("#sched-open").checked, today: today(),
    });
    $(".sched-count").textContent = events.length
      ? `${shown.length} upcoming ${shown.length === 1 ? "tournament" : "tournaments"}`
      : "";
    list.innerHTML = !events.length
      ? `<p class="empty">Tour schedules are read every night. They'll be here after the next read.</p>`
      : shown.length
        ? listHtml(shown, added, example, limit)
        : `<p class="empty">No upcoming tournaments match. Try another state or tour.</p>`;
    $(".sched-more-wrap").hidden = shown.length <= limit;

    const links = linkTours(state);
    $(".sched-links").innerHTML = links.length ? `
      <h3 class="sched-month">More tours${state ? ` in ${escapeHtml(STATES.find((s) => s.code === state)?.name || state)}` : ""}</h3>
      <p class="muted" style="font-size:.82rem;margin-bottom:.5rem">These tours' schedules can't be read automatically yet. Open a tour to see its events, then add one from your page.</p>
      <div class="sched-link-list">${links.map((t) => `<a class="pill pill-plain" href="${escapeHtml(t.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t.name)}${t.verify ? " (check it's running)" : ""} ↗</a>`).join("")}</div>`
      : "";
  };

  const rerender = () => { limit = PAGE; render(); };
  for (const id of ["#sched-state", "#sched-tour", "#sched-tier", "#sched-national", "#sched-open"]) $(id).addEventListener("change", rerender);
  $("#sched-q").addEventListener("input", rerender);
  $(".sched-more").addEventListener("click", () => { limit += PAGE; render(); });

  list.addEventListener("click", async (ev) => {
    const btn = ev.target.closest("button[data-add], button[data-remove]");
    if (!btn || !schedule) return;
    btn.disabled = true;
    const row = btn.closest(".sched-row");
    const eventId = row?.dataset.event;
    try {
      if (btn.dataset.add) {
        const saved = await schedule.add(byId.get(eventId));
        if (saved) added.set(eventId, saved);
        else throw new Error("not saved");
      } else if (await schedule.remove(btn.dataset.remove)) {
        added.delete(eventId);
      } else throw new Error("not removed");
      render();
    } catch {
      btn.disabled = false;
      btn.textContent = "Try again";
    }
  });

  render();
}

async function defaultLoad() {
  const res = await fetch("/api/events");
  return res.ok ? res.json() : { events: [] };
}
