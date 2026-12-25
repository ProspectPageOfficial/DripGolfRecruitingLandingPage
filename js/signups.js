/**
 * signups.js — the switch that pauses new accounts.
 *
 * While SIGNUPS_FROZEN is true:
 *   - every "Create account" / "Get started" / "Create your own" button is
 *     hidden (nav, sign-in page, landing, FAQ, example dashboard);
 *   - #/signup shows a "new accounts are paused" note with a Sign in link;
 *   - /api/signup refuses new accounts (netlify/functions/signup.mjs).
 * Signing in, and everything an existing family does, keeps working.
 *
 * To reopen sign-ups: set this to false and deploy. (Netlify's
 * SIGNUPS_FROZEN environment variable, when set to "true" or "false",
 * overrides this for the server only -- the buttons follow this file.)
 */
export const SIGNUPS_FROZEN = false;

/** The server's view: the environment variable wins when it is set. */
export const signupsFrozen = (env = {}) =>
  env.SIGNUPS_FROZEN === "true" ? true : env.SIGNUPS_FROZEN === "false" ? false : SIGNUPS_FROZEN;
