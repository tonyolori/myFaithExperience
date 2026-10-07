import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AskBox from "@/components/ask/AskBox";
import type { AskIndex } from "@/lib/content/match";

const INDEX: AskIndex = {
  questions: [
    {
      slug: "did-jesus-die-on-the-cross",
      title: "Did Jesus really die on the cross?",
      question: "Did Jesus really die on the cross?",
      excerpt: "The gospels are plain that he died.",
      topics: [],
      keywords: ["muslim*", "mecca"],
    },
  ],
  notes: [
    {
      slug: "finding-salaam-training-manual",
      title: "Finding Salaam training manual",
      label: "Training manual",
      href: "/learn/finding-salaam-training-manual",
      summary: null,
      keywords: ["muslim*", "mecca"],
    },
  ],
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function ask(text: string) {
  const user = userEvent.setup();
  render(<AskBox index={INDEX} />);
  await user.type(screen.getByLabelText("What are you wondering about?"), text);
  await user.click(screen.getByRole("button", { name: "Find answers" }));
  return user;
}

describe("AskBox", () => {
  it("shows matching answers and notes without sending anything", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await ask("Why do Muslims go to Mecca?");
    expect(screen.getByRole("link", { name: /Did Jesus really die on the cross/ })).toHaveAttribute(
      "href",
      "/ask/did-jesus-die-on-the-cross",
    );
    expect(screen.getByText("Finding Salaam training manual")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Download" })).toHaveAttribute(
      "href",
      "/notes/finding-salaam-training-manual/download",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sends a question only once the consent box is ticked", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 201 }));
    const user = await ask("How do I forgive my father?");
    expect(screen.getByText("We haven’t answered this yet.")).toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Send my question" });
    expect(send).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    await user.click(send);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      question: "How do I forgive my father?",
      consent: true,
    });
    expect(await screen.findByText("Thank you. Your question is with us.")).toBeInTheDocument();
  });

  it("shows the support lines for crisis language", async () => {
    await ask("I don't want to live any more, will God forgive me?");
    expect(screen.getByRole("complementary", { name: "Support lines" })).toBeInTheDocument();
  });
});
