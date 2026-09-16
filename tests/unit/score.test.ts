import { describe, expect, it } from "vitest";
import { levelFor, scoreAssessment } from "@/lib/assessment/score";
import { QUESTIONS } from "@/lib/assessment/questions";
import type { AnswerMap } from "@/lib/assessment/types";

// Question indices (0-based) by role, from content/assessment/v1.json:
// bible: 0-3 scored, 4 tags · prayer: 5,7,9 scored, 6 breadth, 8 tags
// salvation: 10-14 scored · discipline: 15,18,19 scored, 16 breadth, 17 tags
// faith: 20 context, 21 tags, 22 breadth, 23-24 scored

describe("levelFor band boundaries", () => {
  it.each([
    [0, "Needs attention"],
    [24, "Needs attention"],
    [25, "Beginner"],
    [44, "Beginner"],
    [45, "Developing"],
    [64, "Developing"],
    [65, "Growing"],
    [79, "Growing"],
    [80, "Strong"],
    [100, "Strong"],
  ])("maps %d to %s", (score, level) => {
    expect(levelFor(score)).toBe(level);
  });
});

describe("scale mapping", () => {
  it.each([
    [0, 0],
    [1, 25],
    [2, 50],
    [3, 75],
    [4, 100],
  ])("option %d scores %d", (option, expected) => {
    // Q1 (idx 0) is the only bible answer, so the area mean equals it.
    const result = scoreAssessment({ 0: option });
    expect(result.areaScores.bible).toBe(expected);
  });
});

describe("statement keys", () => {
  const cases: [number, string, number[]][] = [
    [2, "Q3", [50, 100, 0, 0]],
    [7, "Q8", [50, 100, 50, 0]],
    [10, "Q11", [0, 100, 0, 0]],
    [11, "Q12", [50, 100, 25, 25]],
    [13, "Q14", [0, 25, 100, 0]],
    [24, "Q25", [0, 25, 75, 100]],
  ];
  for (const [idx, name, values] of cases) {
    it(`${name} values are ${values.join("/")}`, () => {
      const area = QUESTIONS[idx].area;
      values.forEach((expected, option) => {
        const result = scoreAssessment({ [idx]: option });
        expect(result.areaScores[area]).toBe(expected);
      });
    });
  }
});

describe("breadth questions", () => {
  it("Q7: positives out of 8, negative scores 0 and emits its tag", () => {
    // Options 0-7 positive, option 8 negative.
    expect(scoreAssessment({ 6: [0, 1, 2, 3] }).areaScores.prayer).toBe(50);
    expect(
      scoreAssessment({ 6: [0, 1, 2, 3, 4, 5, 6, 7] }).areaScores.prayer,
    ).toBe(100);
    const negative = scoreAssessment({ 6: [8] });
    expect(negative.areaScores.prayer).toBe(0);
    expect(negative.tags).toContain("prayer:what-to-pray");
  });

  it("Q17: positives out of 10, 'None consistently' scores 0 with a tag", () => {
    expect(scoreAssessment({ 16: [0, 1, 2, 3, 4] }).areaScores.discipline).toBe(
      50,
    );
    const none = scoreAssessment({ 16: [10] });
    expect(none.areaScores.discipline).toBe(0);
    expect(none.tags).toContain("discipline:none-consistent");
  });

  it("Q23: positives out of 5, both negatives score 0 and emit tags", () => {
    expect(scoreAssessment({ 22: [1, 2, 3, 4, 5] }).areaScores.faith).toBe(100);
    expect(scoreAssessment({ 22: [1] }).areaScores.faith).toBe(20);
    const negatives = scoreAssessment({ 22: [0, 6] });
    expect(negatives.areaScores.faith).toBe(0);
    expect(negatives.tags).toContain("doubt:avoid");
    expect(negatives.tags).toContain("doubt:where-to-look");
  });

  it("mixing the negative with positives still counts only positives", () => {
    expect(scoreAssessment({ 6: [0, 1, 8] }).areaScores.prayer).toBe(25);
  });
});

describe("tag questions", () => {
  it("emits a slug per selected option and nothing for the opt-out", () => {
    const result = scoreAssessment({ 4: [1, 4], 8: [3], 17: [0], 21: [3] });
    expect(result.tags).toEqual(
      expect.arrayContaining([
        "bible:where-to-start",
        "bible:consistency",
        "prayer:distraction",
        "discipline:time",
        "doubt:suffering",
      ]),
    );
  });

  it("the opt-out options emit nothing and never score", () => {
    const result = scoreAssessment({ 4: [6], 8: [6], 17: [7], 21: [9] });
    expect(result.tags).toEqual([]);
    expect(result.areaScores.bible).toBe(0);
  });
});

describe("context question (Q21)", () => {
  it("is stored as doubtFrequency and never scored", () => {
    const often = scoreAssessment({ 20: 4 });
    expect(often.doubtFrequency).toBe(4);
    expect(often.areaScores.faith).toBe(0);

    const never = scoreAssessment({ 20: 0 });
    expect(never.doubtFrequency).toBe(0);
    expect(never.areaScores.faith).toBe(0);
  });

  it("defaults to null when unanswered", () => {
    expect(scoreAssessment({}).doubtFrequency).toBeNull();
  });
});

describe("area and overall scores", () => {
  it("area score is the mean of scored + breadth questions", () => {
    // Prayer: Q6=100, Q7 breadth=50, Q8=100, Q10=50 → mean 75.
    const result = scoreAssessment({ 5: 4, 6: [0, 1, 2, 3], 7: 1, 9: 2 });
    expect(result.areaScores.prayer).toBe(75);
  });

  it("overall is the mean of the five area scores", () => {
    // Only bible answered at 100 → overall 20.
    const result = scoreAssessment({ 0: 4, 1: 4, 2: 1, 3: 4 });
    expect(result.areaScores.bible).toBe(100);
    expect(result.overall).toBe(20);
  });
});

describe("focus areas", () => {
  it("picks the two lowest areas", () => {
    const answers: AnswerMap = {
      0: 4, // bible 100
      5: 2, // prayer 50
      10: 1, // salvation 100
      15: 1, // discipline 25
      23: 0, // faith 0
    };
    expect(scoreAssessment(answers).focusAreas).toEqual([
      "faith",
      "discipline",
    ]);
  });

  it("breaks ties by fixed area order", () => {
    // All areas score 0 → first two in fixed order.
    expect(scoreAssessment({}).focusAreas).toEqual(["bible", "prayer"]);

    // salvation and discipline tie at 25 below others.
    const answers: AnswerMap = {
      0: 4, // bible 100
      5: 4, // prayer 100
      12: 1, // salvation 25
      15: 1, // discipline 25
      23: 4, // faith 100
    };
    expect(scoreAssessment(answers).focusAreas).toEqual([
      "salvation",
      "discipline",
    ]);
  });
});
