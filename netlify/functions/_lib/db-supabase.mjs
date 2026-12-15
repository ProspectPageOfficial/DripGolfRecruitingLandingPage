/**
 * Production backend: Supabase Postgres + Supabase Auth.
 *
 * Uses the SERVICE ROLE key, which bypasses Row Level Security, so this file
 * must only ever run server-side (Netlify Functions). The tables have RLS on
 * with no policies at all -- nobody holding the public key can read or write
 * them directly; every access goes through a function that has already
 * checked who is asking. See supabase/schema.sql.
 */
import { createClient } from "@supabase/supabase-js";

const NO_PERSIST = { auth: { persistSession: false, autoRefreshToken: false } };

const toSession = (s) =>
  s && {
    access_token: s.access_token,
    refresh_token: s.refresh_token,
    expires_at: s.expires_at,
    user: { id: s.user.id, email: s.user.email },
  };

export function supabaseDb() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const admin = createClient(url, key, NO_PERSIST);
  // Sign-in calls get a throwaway client each, so one golfer's session can
  // never linger in a warm function instance and leak into the next request.
  const fresh = () => createClient(url, key, NO_PERSIST);

  const one = async (query) => {
    const { data, error } = await query.maybeSingle();
    if (error) throw new Error(error.message);
    return data;
  };

  return {
    getGolferBySlug: (slug) => one(admin.from("golfers").select("*").eq("slug", slug)),
    getGolferByDomain: (host) => one(admin.from("golfers").select("*").eq("domain", host)),

    async getGolfersByOwner(ownerId) {
      const { data, error } = await admin.from("golfers").select("*").eq("owner_id", ownerId).order("created_at");
      if (error) throw new Error(error.message);
      return data || [];
    },

    async slugTaken(slug) {
      return !!(await one(admin.from("golfers").select("id").eq("slug", slug)));
    },

    async createGolfer({ ownerId, slug, name, domain = null }) {
      const { data, error } = await admin
        .from("golfers")
        .insert({ owner_id: ownerId, slug, name, domain })
        .select("*")
        .single();
      if (error) throw new Error(error.message);
      return data;
    },

    async getDoc(golferId, key) {
      const row = await one(admin.from("golfer_docs").select("value").eq("golfer_id", golferId).eq("key", key));
      return row ? row.value : null;
    },

    async setDoc(golferId, key, value) {
      const { error } = await admin
        .from("golfer_docs")
        .upsert({ golfer_id: golferId, key, value, updated_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
    },

    async deleteDoc(golferId, key) {
      const { error } = await admin.from("golfer_docs").delete().eq("golfer_id", golferId).eq("key", key);
      if (error) throw new Error(error.message);
    },

    async recordAgreement({ userId, email, termsVersion, statement, ip = null, userAgent = null }) {
      const { error } = await admin.from("agreements").insert({
        user_id: userId, email, terms_version: termsVersion, statement, ip, user_agent: userAgent,
      });
      if (error) throw new Error(error.message);
    },

    async countAgreementsSince(ip, sinceIso) {
      const { count, error } = await admin.from("agreements")
        .select("id", { count: "exact", head: true }).eq("ip", ip).gte("accepted_at", sinceIso);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },

    async getAgreements(userId) {
      const { data, error } = await admin.from("agreements").select("*").eq("user_id", userId).order("accepted_at");
      if (error) throw new Error(error.message);
      return data || [];
    },

    async signUp(email, password) {
      // auth.signUp, not admin.createUser: it honours the project's
      // "Confirm email" setting, so an address has to be real before it can
      // sign in. With confirmation on, `session` comes back null.
      const { data, error } = await fresh().auth.signUp({ email, password });
      if (error) return { error: error.message };
      // With "Confirm email" on, Supabase answers a sign-up for an address
      // that already has an account with a look-alike user and no
      // identities, rather than an error (so addresses can't be probed).
      // Creating a page for that user would fail; say so plainly instead.
      if (!data.user || (Array.isArray(data.user.identities) && data.user.identities.length === 0)) {
        return { error: "An account with this email already exists. Sign in instead." };
      }
      return { user: { id: data.user.id, email: data.user.email }, session: toSession(data.session) };
    },

    async signIn(email, password) {
      const { data, error } = await fresh().auth.signInWithPassword({ email, password });
      return error ? null : toSession(data.session);
    },

    async sendPasswordReset(email, redirectTo) {
      // Supabase emails the link; it comes back to `redirectTo` with a
      // recovery session in the URL fragment (#access_token=...&type=recovery).
      // An unknown address is not an error, so this can't be used to probe
      // which emails have accounts.
      const { error } = await fresh().auth.resetPasswordForEmail(email, { redirectTo });
      if (error && error.status === 429) return { error: "rate-limited" };
      if (error) console.error("sendPasswordReset:", error.message);
      return {};
    },

    async setPassword(userId, password) {
      const { error } = await admin.auth.admin.updateUserById(userId, { password });
      return error ? { error: error.message } : {};
    },

    async refresh(refreshToken) {
      const { data, error } = await fresh().auth.refreshSession({ refresh_token: refreshToken });
      return error ? null : toSession(data.session);
    },

    async isConfirmed(userId) {
      const { data, error } = await admin.auth.admin.getUserById(userId);
      return !error && !!data?.user?.email_confirmed_at;
    },

    async deleteAccount(userId, golferIds) {
      // Uploaded files first: they live under <golfer id>/ in each bucket and
      // nothing in Postgres cascades into Storage.
      for (const bucket of ["golfer-videos", "golfer-photos"]) {
        for (const gid of golferIds) {
          const { data, error } = await admin.storage.from(bucket).list(gid, { limit: 1000 });
          if (error) throw new Error(error.message);
          const paths = (data || []).map((f) => `${gid}/${f.name}`);
          if (paths.length) {
            const { error: rmError } = await admin.storage.from(bucket).remove(paths);
            if (rmError) throw new Error(rmError.message);
          }
        }
      }
      // golfers -> golfer_docs cascade. Deleting the user would cascade to
      // golfers too; doing it explicitly keeps this right if that key changes.
      const { error } = await admin.from("golfers").delete().eq("owner_id", userId);
      if (error) throw new Error(error.message);
      const { error: authError } = await admin.auth.admin.deleteUser(userId);
      if (authError) throw new Error(authError.message);
    },

    // ---- Drip Golf Tour sync (tour_players / tour_state / tour_runs) ----
    async listLinkedGolfers() {
      const { data, error } = await admin.from("golfer_docs").select("golfer_id, value").eq("key", "golf-scoring");
      if (error) throw new Error(error.message);
      return (data || [])
        .filter((r) => r.value?.tourPlayerId && !r.value.tourOff)
        .map((r) => ({ golferId: r.golfer_id, tourPlayerId: String(r.value.tourPlayerId) }));
    },

    async listTourPlayers() {
      const out = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await admin.from("tour_players")
          .select("id, name, seasons, hometown, class_year").order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        out.push(...(data || []));
        if (!data || data.length < 1000) return out;
      }
    },

    async upsertTourPlayers(rows) {
      if (!rows.length) return;
      const now = new Date().toISOString();
      const { error } = await admin.from("tour_players")
        .upsert(rows.map((r) => ({ ...r, updated_at: now })), { onConflict: "id" });
      if (error) throw new Error(error.message);
    },

    async getTourState(key) {
      const row = await one(admin.from("tour_state").select("value").eq("key", key));
      return row ? row.value : null;
    },

    async setTourState(key, value) {
      const { error } = await admin.from("tour_state").upsert({ key, value, updated_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
    },

    async logTourRun({ job, ok, summary = {} }) {
      const { error } = await admin.from("tour_runs").insert({ job, ok, summary });
      if (error) throw new Error(error.message);
    },

    async userFromToken(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data?.user ? null : { id: data.user.id, email: data.user.email };
    },
  };
}
