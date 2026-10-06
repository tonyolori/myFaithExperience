// @vitest-environment node
import { describe, expect, it } from "vitest";
import { formatRef, parseReferences } from "@/lib/retrieval/references";
import { THEME_MAP, ThemeMapSchema, matchThemes, planScripture } from "@/lib/retrieval/themes";
import themesJson from "@/content/scripture/themes.json";

const refs = (text: string, crisis = false) => planScripture(text, { crisis }).refs.map(formatRef);
const themes = (text: string) => planScripture(text).themes;

describe("content/scripture/themes.json", () => {
  it("is valid, and every reference is one passage with verses, written the site's way", () => {
    expect(() => ThemeMapSchema.parse(themesJson)).not.toThrow();
    for (const theme of [...THEME_MAP.themes, THEME_MAP.crisis, THEME_MAP.fallback]) {
      for (const reference of theme.references) {
        const parsed = parseReferences(reference, 2);
        expect(parsed, `${theme.id}: ${reference}`).toHaveLength(1);
        expect(formatRef(parsed[0])).toBe(reference);
      }
    }
  });

  it("covers the situations it was asked for", () => {
    const ids = THEME_MAP.themes.map((t) => t.id);
    for (const id of ["grief", "anxiety", "fear", "shame", "loneliness"]) expect(ids).toContain(id);
  });

  it("refuses a reference that is not a verse range", () => {
    const broken = structuredClone(themesJson);
    broken.themes[0].references = ["Psalm 34"];
    expect(ThemeMapSchema.safeParse(broken).success).toBe(false);
  });
});

describe("matchThemes / planScripture", () => {
  it("recognises the situation from the words, not a keyword search", () => {
    expect(themes("my mother died last spring and grief comes in waves")).toEqual(["grief"]);
    expect(themes("I broke up with my boyfriend and I feel so alone")).toEqual(["loneliness"]);
    expect(themes("I'm so ashamed of what I did")).toEqual(["shame"]);
    expect(themes("I'm terrified of the dark")).toEqual(["fear"]);
    expect(themes("I'm so anxious I can't stop thinking about it")).toEqual(["anxiety"]);
  });

  it("gives two situations a turn each, strongest first", () => {
    const plan = planScripture("I am anxious about a job interview on Friday");
    expect(plan.themes).toEqual(["work-money", "anxiety"]);
    expect(plan.refs.map(formatRef).slice(0, 2)).toEqual(["Matthew 6:31-33", "Philippians 4:6-7"]);
  });

  it("puts a typed reference first", () => {
    expect(refs("Psalm 23:1 is all I can hold onto while I grieve")[0]).toBe("Psalm 23:1");
  });

  it("replaces every situation with the safety passages in a crisis", () => {
    const plan = planScripture("I'm angry at my husband and I can't forgive him", { crisis: true });
    expect(plan.basis).toBe("crisis");
    expect(plan.themes).toEqual(["crisis"]);
    expect(plan.refs.map(formatRef)).toEqual(THEME_MAP.crisis.references);
  });

  it("uses the safety passages for despair even when the detector does not fire", () => {
    expect(planScripture("I feel hopeless and I want to give up").basis).toBe("crisis");
  });

  it("falls back to the gentle default set", () => {
    const plan = planScripture("hello");
    expect(plan.basis).toBe("fallback");
    expect(plan.refs.map(formatRef)).toEqual(THEME_MAP.fallback.references);
  });

  it("caps what is looked up", () => {
    expect(refs("I'm grieving, lonely, anxious, afraid, ashamed and exhausted")).toHaveLength(5);
  });

  it("does not trip over contractions and near-miss words", () => {
    // Apostrophes are dropped, so a bare "ill" trigger would catch "I'll".
    expect(themes("I'll tell you later, it's a mission")).toEqual(["fallback"]);
    expect(themes("my relationship broke down")).not.toContain("work-money");
    expect(matchThemes("I will be fine", THEME_MAP.themes)).toEqual([]);
  });

  it("reads curly and straight apostrophes the same way", () => {
    expect(themes("I can’t cope any more")).toEqual(["weariness"]);
    expect(themes("I can't cope any more")).toEqual(["weariness"]);
  });
});
