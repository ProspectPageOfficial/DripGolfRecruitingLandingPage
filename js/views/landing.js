/**
 * views/landing.js — the signed-out front door.
 * Short copy, big type. Says what it is, shows the price, then gets out
 * of the way.
 */
import { html, raw } from "../lib/dom.js";
import { sitePreview } from "../lib/thumbs.js";
import { colleges } from "../data/colleges.js";
import { PUBLIC_SITE } from "../config.js";
import { SIGNUPS_FROZEN } from "../signups.js";
import { NON_MEMBER_PLAN } from "./domain.js";

/**
 * Each step is a screenshot of this app run for "Ava Reed", a made-up golfer
 * entered through the sign-up demo (#/signup -> #/welcome). Never a real
 * player: these images are public, and real juniors are minors. Re-shoot
 * them when the UI changes; they will not update on their own.
 */
const STEPS = [
  {
    title: "Build your page",
    body: "Bio, results and swing video. One link.",
    img: "assets/example-page.webp",
    alt: "Example recruiting page preview for a sample golfer: hometown, age, height, class year, school and GPA",
  },
  {
    title: "See your fit",
    body: `${colleges.length.toLocaleString()} NCAA programs, scored 0–100.`,
    img: "assets/example-fit.webp",
    alt: "Example College Best Fit result: a score of 88, Likely, comparing the golfer's rank, GPA and SAT with the program's averages",
  },
  {
    title: "Send it to coaches",
    body: "Pick your targets. Send each coach one link.",
    img: "assets/example-share.webp",
    alt: "Example list of Likely-fit college programs, each with its fit score, conference and roster rank",
  },
];

/**
 * The plans. Data, not markup: adding a tier is a few lines in this array.
 * `cta` points at #/signup because there is no checkout yet -- when Stripe
 * lands, this field is the one place that changes.
 */
const TIERS = [
  {
    key: "nonMember",
    name: "Non-Members",
    price: "$50",
    cadence: "/ month",
    upfront: "+ $399 one-time setup",
    featured: false,
    cta: "Get started",
  },
  {
    name: "Drip Golf Premium Members",
    price: "Included",
    upfront: "Services are included",
    featured: true,
    cta: "Get started",
  },
];

const ticketHalf = (t) => html`
  <div class="ticket-half${t.featured ? " ticket-featured" : ""}">
    ${raw(t.badge ? html`<span class="plan-badge">${t.badge}</span>` : "")}
    <div class="plan-name">${t.name}</div>
    <div class="plan-price serif">
      ${raw(t.was ? html`<s>${t.was}</s>` : "")}${t.price}${raw(t.cadence ? html`<small>${` ${t.cadence}`}</small>` : "")}
    </div>
    <div class="plan-upfront">${raw([].concat(t.upfront).map((line) => html`<span>${line}</span>`).join(""))}</div>
    ${raw(SIGNUPS_FROZEN ? "" : html`<a class="btn btn-lg btn-block ${t.featured ? "btn-cream" : ""}" href="#/signup">${t.cta} &rarr;</a>`)}
  </div>
`;

export function landing() {
  return html`
    <section class="hero">
      <div class="container">
        <div class="hero-grid">
          <div>
            <h1 class="serif">Your Game.<br />Your Future.</h1>
            <p class="hero-sub serif">Your College Recruiting is <em class="accent">One Link</em> Away</p>
          </div>
          <!-- The whole card is the link, to the example golfer's dashboard
               (#/example shows it to a signed-out visitor, labelled as an example). The preview is the
               same live, scaled frame the dashboard itself shows
               (pointer-events: none), so clicks fall through to the <a>. -->
          <a class="live-example" href="#/example">
            ${raw(sitePreview(PUBLIC_SITE))}
            <span class="btn btn-lg btn-block">See a live example &rarr;</span>
          </a>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <ol class="steps">
          ${raw(STEPS.map((step, i) => html`
            <li>
              <span class="step-num serif">0${i + 1}</span>
              <h3 class="serif">${step.title}</h3>
              <p>${step.body}</p>
              <img class="step-img" src="${step.img}" alt="${step.alt}" loading="lazy" width="1200" height="750" />
            </li>`).join(""))}
        </ol>
      </div>
    </section>

    <!-- Deliberately no id="pricing" and no nav link to it. Routing here is
         hash-based, so <a href="#pricing"> would set location.hash, wake the
         router, match no route and render "That page does not exist." -->
    <section class="section section-green">
      <div class="container">
        <h2 class="section-title serif section-title-tight">Included for <em>Drip Golf Members.</em></h2>
        <p class="member-cta">
          <a href="https://www.dripgolftour.com/membership" target="_blank" rel="noopener noreferrer"
            >Click here to become a member &rarr;<span class="sr-only"> (opens in a new tab)</span></a>
        </p>
        <div class="ticket${NON_MEMBER_PLAN ? "" : " ticket-single"}">
          ${raw(TIERS.filter((t) => NON_MEMBER_PLAN || t.key !== "nonMember").map(ticketHalf).join(""))}
        </div>
      </div>
    </section>
  `;
}
