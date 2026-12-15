/**
 * Local-only backend: one JSON file, so the whole site can be run and
 * clicked through without a Supabase project. Only loads when DRIP_DEV=1.
 *
 * Passwords are scrypt-hashed even here -- the file is plain text on disk,
 * and "it's only dev" is how real passwords end up in a test fixture.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";

const HOUR = 3600;

export function devDb(file = process.env.DRIP_DEV_DB || ".dev-data/db.json") {
  const load = () => {
    try { return JSON.parse(readFileSync(file, "utf8")); }
    catch { return { users: [], golfers: [], docs: {}, tokens: {} }; }
  };
  const save = (d) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(d, null, 2));
  };

  const hash = (pw, salt = randomBytes(16).toString("hex")) =>
    `${salt}:${scryptSync(pw, salt, 32).toString("hex")}`;
  const check = (pw, stored) => {
    const [salt, h] = stored.split(":");
    return timingSafeEqual(Buffer.from(h, "hex"), scryptSync(pw, salt, 32));
  };

  const issue = (d, user) => {
    const access = randomBytes(24).toString("hex");
    const refresh = randomBytes(24).toString("hex");
    const expires_at = Math.floor(Date.now() / 1000) + HOUR;
    d.tokens[access] = { userId: user.id, expires_at };
    d.tokens[`r:${refresh}`] = { userId: user.id };
    return { access_token: access, refresh_token: refresh, expires_at, user: { id: user.id, email: user.email } };
  };

  return {
    async getGolferBySlug(slug) { return load().golfers.find((g) => g.slug === slug) || null; },
    async getGolferByDomain(host) { return load().golfers.find((g) => g.domain === host) || null; },
    async getGolfersByOwner(ownerId) { return load().golfers.filter((g) => g.owner_id === ownerId); },
    async slugTaken(slug) { return load().golfers.some((g) => g.slug === slug); },

    async createGolfer({ ownerId, slug, name, domain = null }) {
      const d = load();
      if (d.golfers.some((g) => g.slug === slug)) throw new Error("duplicate slug");
      const golfer = { id: randomUUID(), owner_id: ownerId, slug, name, domain };
      d.golfers.push(golfer);
      save(d);
      return golfer;
    },

    async getDoc(golferId, key) { return load().docs[`${golferId}/${key}`] ?? null; },
    async setDoc(golferId, key, value) { const d = load(); d.docs[`${golferId}/${key}`] = value; save(d); },
    async deleteDoc(golferId, key) { const d = load(); delete d.docs[`${golferId}/${key}`]; save(d); },

    async recordAgreement({ userId, email, termsVersion, statement, ip = null, userAgent = null }) {
      const d = load();
      d.agreements = d.agreements || [];
      d.agreements.push({
        id: d.agreements.length + 1, user_id: userId, email, terms_version: termsVersion,
        statement, ip, user_agent: userAgent, accepted_at: new Date().toISOString(),
      });
      save(d);
    },
    async countAgreementsSince(ip, sinceIso) {
      return (load().agreements || []).filter((a) => a.ip === ip && a.accepted_at >= sinceIso).length;
    },
    async getAgreements(userId) { return (load().agreements || []).filter((a) => a.user_id === userId); },

    async signUp(email, password) {
      const d = load();
      email = email.toLowerCase();
      if (d.users.some((u) => u.email === email)) return { error: "User already registered" };
      const user = { id: randomUUID(), email, password: hash(password) };
      d.users.push(user);
      const session = issue(d, user);
      save(d);
      return { user: { id: user.id, email }, session };
    },

    async signIn(email, password) {
      const d = load();
      const user = d.users.find((u) => u.email === String(email).toLowerCase());
      if (!user || !check(password, user.password)) return null;
      const session = issue(d, user);
      save(d);
      return session;
    },

    // No real email here: the link Supabase would send goes in d.outbox, so
    // tests (and someone clicking through locally) can follow it.
    async sendPasswordReset(email, redirectTo) {
      const d = load();
      const user = d.users.find((u) => u.email === String(email).toLowerCase());
      if (user) {
        const s = issue(d, user);
        d.outbox = d.outbox || [];
        d.outbox.push({ to: user.email, link:
          `${redirectTo}#access_token=${s.access_token}&refresh_token=${s.refresh_token}&expires_at=${s.expires_at}&type=recovery` });
        save(d);
      }
      return {};
    },

    async setPassword(userId, password) {
      const d = load();
      const user = d.users.find((u) => u.id === userId);
      if (!user) return { error: "User not found" };
      user.password = hash(password);
      save(d);
      return {};
    },

    async refresh(refreshToken) {
      const d = load();
      const t = d.tokens[`r:${refreshToken}`];
      const user = t && d.users.find((u) => u.id === t.userId);
      if (!user) return null;
      delete d.tokens[`r:${refreshToken}`];
      const session = issue(d, user);
      save(d);
      return session;
    },

    // The dev backend has no confirmation emails: every account is confirmed.
    async isConfirmed(userId) { return load().users.some((u) => u.id === userId); },

    async deleteAccount(userId, golferIds) {
      const d = load();
      d.users = d.users.filter((u) => u.id !== userId);
      d.golfers = d.golfers.filter((g) => g.owner_id !== userId);
      for (const k of Object.keys(d.docs)) if (golferIds.includes(k.split("/")[0])) delete d.docs[k];
      for (const [k, t] of Object.entries(d.tokens)) if (t.userId === userId) delete d.tokens[k];
      d.agreements = (d.agreements || []).filter((a) => a.user_id !== userId);
      save(d);
    },

    // ---- Drip Golf Tour sync ----
    async listLinkedGolfers() {
      return Object.entries(load().docs)
        .filter(([k, v]) => k.endsWith("/golf-scoring") && v?.tourPlayerId && !v.tourOff)
        .map(([k, v]) => ({ golferId: k.split("/")[0], tourPlayerId: String(v.tourPlayerId) }));
    },
    async listTourPlayers() {
      return Object.values(load().tourPlayers || {}).sort((a, b) => a.id.localeCompare(b.id));
    },
    async upsertTourPlayers(rows) {
      const d = load();
      d.tourPlayers ||= {};
      for (const r of rows) d.tourPlayers[r.id] = { ...(d.tourPlayers[r.id] || {}), ...r };
      save(d);
    },
    async getTourState(key) { return (load().tourState || {})[key] ?? null; },
    async setTourState(key, value) { const d = load(); (d.tourState ||= {})[key] = value; save(d); },
    async logTourRun({ job, ok, summary = {} }) {
      const d = load();
      (d.tourRuns ||= []).push({ job, ok, summary, finished_at: new Date().toISOString() });
      save(d);
    },
    async listTourRuns() { return load().tourRuns || []; },

    async userFromToken(token) {
      const d = load();
      const t = d.tokens[token];
      if (!t || t.expires_at < Date.now() / 1000) return null;
      const user = d.users.find((u) => u.id === t.userId);
      return user ? { id: user.id, email: user.email } : null;
    },
  };
}
