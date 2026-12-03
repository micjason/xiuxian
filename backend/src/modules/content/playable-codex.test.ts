import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { applySchoolResonance } from "../combat/skill-resonance.js";
import type { CombatSkill } from "../combat/battle.js";
import { contentGearSets, contentItems, contentSkills } from "../../db/schema.js";
import { withDb } from "../../test/db.js";
import { CODEX_SETS, CODEX_SKILLS, installPlayableCodex } from "./playable-codex.js";

const migration = readFileSync(new URL("../../../drizzle/0080_playable_sets_and_skills.sql", import.meta.url), "utf8");

async function ensureColumns(db: Parameters<Parameters<typeof withDb>[0]>[0]) {
  for (const statement of migration
    .split("--> statement-breakpoint")
    .map((part) => part.replace(/^--.*$/gm, "").trim())
    .filter(Boolean)) {
    await db.execute(sql.raw(statement));
  }
}

function auto(slug: string, school: string): CombatSkill {
  return { slug, name: slug, castMode: "auto", castEveryAttacks: 4, damageMultBp: 10000, school, effects: [{ kind: "attack_up", valueBp: 1000, durationSeconds: 3 }] };
}

describe("playable codex", () => {
  it("gives every major realm a 6-piece set and at least 30 skills", () => {
    expect(CODEX_SETS).toHaveLength(8);
    expect(new Set(CODEX_SETS.map((set) => set.stage)).size).toBe(8);
    for (const set of CODEX_SETS) {
      expect(set.tiers.map((tier) => tier.pieces)).toEqual([2, 4, 6]);
    }
    expect(CODEX_SKILLS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(CODEX_SKILLS.map((skill) => skill.slug)).size).toBe(CODEX_SKILLS.length);
    for (const skill of CODEX_SKILLS) {
      expect(skill.effectText.length).toBeGreaterThan(0);
      expect(skill.school.length).toBeGreaterThan(0);
    }
  });

  it("adds a resonance effect only when two skills of the same school are running", () => {
    const single = applySchoolResonance([auto("a", "jinsha")]);
    expect(single[0]?.effects).toHaveLength(1);
    const paired = applySchoolResonance([auto("a", "jinsha"), auto("b", "jinsha"), auto("c", "chiyan")]);
    expect(paired[0]?.effects?.map((effect) => effect.kind)).toEqual(["attack_up", "defense_down"]);
    expect(paired[1]?.effects).toHaveLength(1);
    expect(paired[2]?.effects).toHaveLength(1);
  });

  it("writes sets, pieces and skills once, and does not overwrite a later edit", async () => {
    await withDb(async (db) => {
      await ensureColumns(db);
      const first = await installPlayableCodex(db);
      expect(first.changed).toBe(true);
      expect(await db.select().from(contentGearSets)).toHaveLength(8);
      expect((await db.select().from(contentItems)).filter((row) => row.setSlug)).toHaveLength(48);
      expect(await db.select().from(contentSkills)).toHaveLength(CODEX_SKILLS.length);
      await db.update(contentSkills).set({ displayName: "改过的吐纳" }).where(sql`slug = 'skill_tuna'`);
      const second = await installPlayableCodex(db);
      expect(second.changed).toBe(false);
      const [kept] = await db.select().from(contentSkills).where(sql`slug = 'skill_tuna'`);
      expect(kept?.displayName).toBe("改过的吐纳");
      expect(kept?.school).toBe("yangxin");
      expect(kept?.effects?.[0]?.kind).toBe("heal");
    });
  });
});
