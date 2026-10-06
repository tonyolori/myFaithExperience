import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AiFeedback from "@/components/feedback/AiFeedback";

const REQUEST = "I'm anxious about my exams";
const PRAYER = "Lord, steady my mind tonight.";

let bodies: Record<string, unknown>[];

beforeEach(() => {
  bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderIt() {
  render(
    <AiFeedback kind="prayer" request={REQUEST} response={PRAYER} references={["Philippians 4:6-7"]} page="/prayers" />,
  );
}

describe("feedback on a generated prayer", () => {
  it("'Helpful' sends a rating and nothing else", async () => {
    renderIt();
    await userEvent.click(screen.getByRole("button", { name: /helpful/i }));
    expect(await screen.findByText(/glad it helped/i)).toBeInTheDocument();
    expect(bodies).toEqual([{ kind: "prayer", rating: "helpful", page: "/prayers" }]);
  });

  it("sharing starts off, and then neither the request nor the prayer is sent", async () => {
    renderIt();
    await userEvent.click(screen.getByRole("button", { name: /not quite right/i }));
    const toggle = screen.getByRole("switch", { name: /include what i wrote/i });
    expect(toggle).toHaveAttribute("aria-checked", "false");

    await userEvent.click(screen.getByLabelText(/reference looks wrong/i));
    await userEvent.click(screen.getByRole("button", { name: /send feedback/i }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      kind: "prayer",
      rating: "not_helpful",
      issues: ["reference-wrong"],
      includeContent: false,
    });
    expect(JSON.stringify(bodies[0])).not.toContain("anxious");
    expect(JSON.stringify(bodies[0])).not.toContain("steady my mind");
    expect(await screen.findByText(/thank you/i)).toBeInTheDocument();
  });

  it("switching sharing on sends the request, the prayer and its references", async () => {
    renderIt();
    await userEvent.click(screen.getByRole("button", { name: /not quite right/i }));
    await userEvent.click(screen.getByRole("switch", { name: /include what i wrote/i }));
    await userEvent.type(screen.getByPlaceholderText(/in your own words/i), "too generic");
    await userEvent.click(screen.getByRole("button", { name: /send feedback/i }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      includeContent: true,
      request: REQUEST,
      response: PRAYER,
      references: ["Philippians 4:6-7"],
      message: "too generic",
    });
  });

  it("shows the server's message when sending fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Try later." }), { status: 429 })),
    );
    renderIt();
    await userEvent.click(screen.getByRole("button", { name: /not quite right/i }));
    await userEvent.click(screen.getByLabelText(/tone felt off/i));
    await userEvent.click(screen.getByRole("button", { name: /send feedback/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Try later.");
  });
});
