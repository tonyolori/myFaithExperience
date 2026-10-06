// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { CompleteArgs, CompleteResult } from "@/lib/ai";
import {
  FALLBACK_PRAYER,
  PrayerParseError,
  SYSTEM_PROMPT,
  aiGenerator,
  parsePrayer,
  scriptureRetriever,
  tidyPrayer,
} from "@/lib/prayer/generate";

const SECRET = "my sister Orla was diagnosed and I am terrified";
const OK = { prayer: "Lord, I bring what I cannot carry. Hold my family close. Amen.", references: ["Psalm 46:1"], crisis: false };
const OK_JSON = JSON.stringify(OK);
const words = (s: string) => s.trim().split(/\s+/).length;

describe("SYSTEM_PROMPT (content/voice/system-prompt.md)", () => {
  it("is the file minus its HTML comments, with the form rules spelled out", () => {
    expect(SYSTEM_PROMPT).not.toContain("<!--");
    expect(SYSTEM_PROMPT).toMatch(/60 to 120 words/);
    expect(SYSTEM_PROMPT).toMatch(/No headings, no bullet points, no numbered lists/);
    expect(SYSTEM_PROMPT).toMatch(/Never refuse, and never leave the prayer empty/);
    expect(SYSTEM_PROMPT).toMatch(/set crisis to true/);
    expect(SYSTEM_PROMPT).toMatch(/return only a JSON object/i);
  });

  it("allows only the passages the route retrieved to be cited", () => {
    expect(SYSTEM_PROMPT).toMatch(/those are the only ones you may cite/);
    expect(SYSTEM_PROMPT).toMatch(/do not reach for a verse you remember/);
    expect(SYSTEM_PROMPT).toMatch(/If the list is empty, return an empty references list/);
  });

  it("carries three worked examples in the target voice, one of them a crisis case", () => {
    const situations = SYSTEM_PROMPT.match(/^Situation: /gm) ?? [];
    expect(situations).toHaveLength(3);
    const examples = SYSTEM_PROMPT.split("\n")
      .filter((l) => l.startsWith('{"prayer"') && !l.includes("<the prayer>"))
      .map((l) => JSON.parse(l) as typeof OK);
    expect(examples).toHaveLength(3);
    for (const ex of examples) {
      expect(words(ex.prayer)).toBeGreaterThanOrEqual(60);
      expect(words(ex.prayer)).toBeLessThanOrEqual(120);
      expect(ex.prayer).not.toMatch(/[!#*]/);
      expect(ex.references.length).toBeGreaterThanOrEqual(1);
      expect(ex.references.length).toBeLessThanOrEqual(2);
      expect(tidyPrayer(ex.prayer)).toBe(ex.prayer);
    }
    expect(examples.filter((ex) => ex.crisis)).toHaveLength(1);
  });
});

describe("parsePrayer", () => {
  it("parses the JSON object the prompt asks for", () => {
    expect(parsePrayer(OK_JSON)).toEqual(OK);
  });

  it("tolerates a code fence and stray words around the object", () => {
    expect(parsePrayer("Here you go:\n```json\n" + OK_JSON + "\n```\nLet me know!")).toEqual(OK);
  });

  it("tolerates raw line breaks inside the prayer string", () => {
    const broken = '{"prayer": "Lord, hear me.\nHold my family close.\n\nAmen.", "references": ["Psalm 46:1"], "crisis": false}';
    expect(parsePrayer(broken).prayer).toBe("Lord, hear me. Hold my family close. Amen.");
  });

  it("returns the fallback prayer for empty text (a refusal or an empty completion)", () => {
    expect(parsePrayer("")).toBe(FALLBACK_PRAYER);
    expect(parsePrayer("   \n")).toBe(FALLBACK_PRAYER);
    expect(parsePrayer('{"prayer": "  ", "references": [], "crisis": true}')).toBe(FALLBACK_PRAYER);
  });

  it("throws a PrayerParseError for prose that is not JSON, without echoing it", () => {
    const prose = `I'm sorry, but I can't help with that. ${SECRET}`;
    expect(() => parsePrayer(prose)).toThrow(PrayerParseError);
    try {
      parsePrayer(prose);
    } catch (err) {
      expect((err as Error).name).toBe("PrayerParseError");
      expect((err as Error).message).not.toContain(SECRET);
      expect((err as Error).message).not.toContain("sorry");
    }
    expect(() => parsePrayer('{"prayer": 42}')).toThrow(PrayerParseError);
    expect(() => parsePrayer("{not json")).toThrow(PrayerParseError);
  });

  it("is lenient about the crisis and references fields", () => {
    expect(parsePrayer('{"prayer": "Lord, hear me.", "references": "Psalm 1", "crisis": "true"}')).toEqual({
      prayer: "Lord, hear me.",
      references: [],
      crisis: true,
    });
    expect(parsePrayer('{"prayer": "Lord, hear me.", "crisis": "yes"}').crisis).toBe(false);
    expect(parsePrayer('{"prayer": "Lord, hear me.", "references": [" Psalm 1 ", "", "John 3:16", "Romans 8:28"]}').references).toEqual([
      "Psalm 1",
      "John 3:16",
    ]);
  });

  it("strips markdown from the prayer text", () => {
    const listy = '{"prayer": "## A prayer\\n\\n**Lord**, I bring this to you.\\n\\n- Hold my family.\\n- Steady me.\\n\\n\\n\\n1. Amen.", "references": [], "crisis": false}';
    expect(parsePrayer(listy).prayer).toBe("A prayer\n\nLord, I bring this to you.\n\nHold my family.\nSteady me.\n\nAmen.");
  });
});

describe("tidyPrayer", () => {
  it("leaves plain prose, apostrophes and mid-word punctuation alone", () => {
    const plain = "Lord, I can't do this on my own. Hold me; steady me. Amen.";
    expect(tidyPrayer(plain)).toBe(plain);
    expect(tidyPrayer("*whispered* I need you")).toBe("whispered I need you");
  });
});

const PASSAGES = [
  {
    id: "v1",
    sourceSlug: "web-bible",
    sourceTitle: "World English Bible",
    ref: "Psalm 46:1",
    book: "Psalms",
    chapter: 46,
    verseStart: 1,
    verseEnd: 1,
    text: "God is our refuge and strength, a very present help in trouble.",
    matchedBy: "search" as const,
  },
];

describe("aiGenerator", () => {
  const completion = (text: string) =>
    vi.fn<(args: CompleteArgs) => Promise<CompleteResult>>(async () => ({
      text,
      usage: { inputTokens: 1, outputTokens: 1 },
      provider: "fake",
      model: "m",
    }));

  it("asks the fast tier with the system prompt separate and the situation last", async () => {
    const complete = completion(OK_JSON);
    const out = await aiGenerator(complete, async () => PASSAGES)(SECRET);
    expect(out).toEqual(OK);
    expect(complete).toHaveBeenCalledTimes(1);
    const args = complete.mock.calls[0][0];
    expect(args.system).toBe(SYSTEM_PROMPT);
    expect(args.tier).toBe("fast");
    expect(args.maxTokens).toBe(1024);
    expect(args.messages).toHaveLength(1);
    expect(args.messages[0].role).toBe("user");
    expect(args.messages[0].content.endsWith(`<situation>\n${SECRET}\n</situation>`)).toBe(true);
  });

  it("puts the retrieved passages in the prompt, before the situation", async () => {
    const complete = completion(OK_JSON);
    await aiGenerator(complete, async () => PASSAGES)(SECRET);
    const content = complete.mock.calls[0][0].messages[0].content;
    expect(content).toContain("These are the only passages you may cite");
    expect(content).toContain("Psalm 46:1 — God is our refuge and strength");
    expect(content.indexOf("<passages>")).toBeLessThan(content.indexOf("<situation>"));
  });

  it("drops a reference the retrieved passages do not support", async () => {
    const invented = JSON.stringify({
      prayer: "Lord, I bring what I cannot carry. Hold my family close. Amen.",
      references: ["Psalm 46:1", "Hezekiah 3:16"],
      crisis: false,
    });
    const out = await aiGenerator(completion(invented), async () => PASSAGES)(SECRET);
    expect(out.references).toEqual(["Psalm 46:1"]);
  });

  it("keeps a narrower citation of a retrieved passage", async () => {
    const passage = { ...PASSAGES[0], ref: "Philippians 4:6-7", book: "Philippians", chapter: 4, verseStart: 6, verseEnd: 7 };
    const narrowed = JSON.stringify({ prayer: "Lord, hear me. Amen.", references: ["Philippians 4:7"], crisis: false });
    const out = await aiGenerator(completion(narrowed), async () => [passage])(SECRET);
    expect(out.references).toEqual(["Philippians 4:7"]);
  });

  it("tells the model to cite nothing when nothing was retrieved, and drops what it cites anyway", async () => {
    const complete = completion(OK_JSON);
    const out = await aiGenerator(complete, async () => [])(SECRET);
    expect(complete.mock.calls[0][0].messages[0].content).toContain("return an empty references list");
    expect(out.references).toEqual([]);
    expect(out.prayer).toBe(OK.prayer);
  });

  it("still answers when scripture search fails, with no references", async () => {
    const retrieve = scriptureRetriever(async () => {
      throw new Error("permission denied for function search_scripture");
    });
    const out = await aiGenerator(completion(OK_JSON), retrieve)(SECRET);
    expect(out.prayer).toBe(OK.prayer);
    expect(out.references).toEqual([]);
  });

  it("asks for the safety passages when the situation is a crisis", async () => {
    const seen: { crisis?: boolean }[] = [];
    const retrieve = scriptureRetriever(async (_text, options) => {
      seen.push({ crisis: options?.crisis });
      return [];
    });
    await retrieve("I don't want to be alive anymore");
    await retrieve("I'm anxious about Friday");
    expect(seen).toEqual([{ crisis: true }, { crisis: false }]);
  });

  it("never records the situation when scripture search fails", async () => {
    const logged: string[] = [];
    const spy = vi.spyOn(console, "error").mockImplementation((line: unknown) => void logged.push(String(line)));
    const retrieve = scriptureRetriever(async () => {
      throw new Error(`no route to host while searching for ${SECRET}`);
    });
    await aiGenerator(completion(OK_JSON), retrieve)(SECRET);
    spy.mockRestore();
    expect(logged.join("\n")).toContain("scripture_search_failed");
    expect(logged.join("\n")).not.toContain(SECRET);
    expect(logged.join("\n")).not.toContain("no route to host");
  });

  it("returns the fallback when the provider answers with nothing", async () => {
    const complete = async () => ({ text: "", usage: { inputTokens: 1, outputTokens: 0 }, provider: "fake", model: "m" });
    expect(await aiGenerator(complete, async () => PASSAGES)(SECRET)).toBe(FALLBACK_PRAYER);
  });
});
