#!/usr/bin/env node
/**
 * tools/check-fit-commitments.mjs — does College Best Fit agree with what
 * actually happened?
 *
 * Reads real college commitments (tools/data/ajga-commitments-2024: player,
 * JGS rank shortly before committing, the college, boys/girls) and scores each
 * player against the college they chose, with the live engine and data.
 * A sound model should put most real commitments in Target or Likely: these
 * players DID get there. Many in Reach means the model is too harsh; nearly
 * all at 100 means it is too soft to tell schools apart.
 *
 * Run: node tools/check-fit-commitments.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { colleges } from "../js/data/colleges.js";
import { scoreSchool, schoolForTeam, fieldsTeam, BANDS } from "../js/lib/fit.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = path.join(here, "data", "ajga-commitments-2024", "commitments.txt");

const norm = (s) => String(s).toLowerCase().replace(/^verbal:\s*/, "").replace(/\(.*?\)/g, " ")
  .replace(/&/g, " and ").replace(/[.,'’-]/g, " ").replace(/\bthe\b/g, " ").replace(/\s+/g, " ").trim();
// AJGA's spelling -> our college id, where the names differ.
const ALIAS = {
  "texas a and m university": "ncaa-697", "university of south carolina": "ncaa-648",
  "university of north carolina chapel hill": "ncaa-457", "university of tennessee": "ncaa-694",
  "university of wisconsin": "ncaa-796", "university of colorado": "ncaa-157",
  "penn state university": "ncaa-539", "virginia tech": "ncaa-742", "university of missouri": "ncaa-434",
  "sacramento state university": "ncaa-101", "claremont mudd scripps": "ncaa-142",
  "university of alabama": "ncaa-8", "university of georgia": "ncaa-257",
  "wesleyan university": "ncaa-764", "university of texas at austin": "texas",
  "brigham young university": "byu", "stanford university": "stanford", "vanderbilt university": "vanderbilt",
  "oklahoma state university": "oklahoma-st", "furman university": "furman", "columbia university": "ncaa-158",
};
const byNorm = new Map(colleges.map((c) => [norm(c.name), c]));
const byId = new Map(colleges.map((c) => [c.id, c]));

/** Score every real commitment against the college it went to. */
export function checkCommitments() {
  const rows = fs.readFileSync(FILE, "utf8").split("\n").filter((l) => l && !l.startsWith("#"))
    .map((l) => { const [name, cls, college, rank, team] = l.split("|"); return { name, cls, college, rank: Number(rank), team }; });

  const results = []; const unmatched = [];
  for (const r of rows) {
    const key = norm(r.college);
    const school = ALIAS[key] ? byId.get(ALIAS[key]) : byNorm.get(key);
    if (!school || !fieldsTeam(school, r.team)) { unmatched.push(r.college); continue; }
    const s = schoolForTeam(school, r.team);
    const fit = scoreSchool({ nationalRank: r.rank, gender: r.team }, s);
    results.push({ ...r, school: s.name, division: s.division, roster: s.avgRosterSeniorJgsRank,
      ratio: r.rank / s.avgRosterSeniorJgsRank, athletic: fit.athletic, tier: fit.tier });
  }
  const tiers = { likely: 0, target: 0, reach: 0 };
  for (const r of results) tiers[r.tier]++;
  return { results, unmatched, tiers };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { results, unmatched } = checkCommitments();
  const pct = (n) => `${Math.round((100 * n) / results.length)}%`;
  const tiers = { likely: 0, target: 0, reach: 0 };
  for (const r of results) tiers[r.tier]++;
  const ratios = results.map((r) => r.ratio).sort((a, b) => a - b);
  const q = (p) => ratios[Math.min(ratios.length - 1, Math.floor(p * ratios.length))];
  console.log(`Scored ${results.length} real commitments (${unmatched.length} colleges not in the database: ${[...new Set(unmatched)].join("; ")})`);
  console.log(`Tier the model gives the college they chose: Likely ${tiers.likely} (${pct(tiers.likely)}), Target ${tiers.target} (${pct(tiers.target)}), Reach ${tiers.reach} (${pct(tiers.reach)})`);
  console.log(`Golfer rank / roster number: 10th pct ${q(0.1).toFixed(2)}, median ${q(0.5).toFixed(2)}, 90th pct ${q(0.9).toFixed(2)}   (curve: ${BANDS.rankBest} -> 100, ${BANDS.rankWorst} -> 0)`);
  for (const d of ["D1", "D2", "D3", "NAIA"]) {
    const g = results.filter((r) => r.division === d); if (!g.length) continue;
    const t = { likely: 0, target: 0, reach: 0 }; for (const r of g) t[r.tier]++;
    const med = g.map((r) => r.ratio).sort((a, b) => a - b)[g.length >> 1];
    console.log(`  ${d}: ${g.length} commits, median ratio ${med.toFixed(2)}, Likely ${t.likely} / Target ${t.target} / Reach ${t.reach}`);
  }
  if (process.argv.includes("--list")) {
    for (const r of results.sort((a, b) => b.ratio - a.ratio)) {
      console.log(`  ${r.tier.padEnd(6)} ${String(r.athletic).padStart(3)}  #${r.rank} vs #${r.roster} (${r.ratio.toFixed(2)}x)  ${r.team} -> ${r.school}`);
    }
  }
}
