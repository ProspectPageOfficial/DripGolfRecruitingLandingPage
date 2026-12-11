/**
 * legal-version.js — the one place the current Terms version and the sign-up
 * agreement wording live.
 *
 * Shared by the browser (views/legal.js shows the date, views/signup.js shows
 * the checkbox) and the server (netlify/functions/signup.mjs saves both in
 * the agreements record). Keep it free of imports so both sides can load it.
 *
 * When the Terms or Privacy Policy change in a way that matters, update
 * TERMS_VERSION to the new effective date. Every agreement saved after that
 * records the new version, so you can always tell which text a parent agreed to.
 */
export const TERMS_VERSION = "October 21, 2026";

export const CONSENT_TEXT =
  "I am 18 or older and the parent or legal guardian of the golfer, and I agree to the Terms of Service and Privacy Policy.";
