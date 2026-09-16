import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AssessmentFlow from "@/components/assessment/AssessmentFlow";
import { db } from "@/lib/store/db";
import { useAssessmentFlow } from "@/lib/state/assessmentFlow";
import type { AnswerMap } from "@/lib/assessment/types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

async function seedAttempt(idx: number, answers: AnswerMap) {
  await db.assessments.put({
    id: "test-attempt",
    version: 1,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    completedAt: null,
    idx,
    answers,
  });
}

function nextButton() {
  return screen.getByRole("button", { name: /continue|next|see my reflection/i });
}

beforeEach(async () => {
  cleanup();
  await db.delete();
  await db.open();
  useAssessmentFlow.setState({ hydrated: false, id: null, idx: 0, answers: {} });
});

describe("Next is disabled until the question is answered", () => {
  it("scale (Q1): disabled 'Continue' becomes enabled 'Next' on select", async () => {
    render(<AssessmentFlow />);
    await screen.findByText(
      "How comfortable are you with understanding what a Bible passage is actually saying?",
    );
    expect(nextButton()).toBeDisabled();
    expect(nextButton()).toHaveTextContent("Continue");

    await userEvent.click(
      screen.getByRole("button", { name: "I often struggle to understand it" }),
    );
    expect(nextButton()).toBeEnabled();
    expect(nextButton()).toHaveTextContent("Next");
  });

  it("statement (Q3): disabled until a lettered option is picked", async () => {
    await seedAttempt(2, { 0: 0, 1: 0 });
    render(<AssessmentFlow />);
    await screen.findByText("Question 3 of 25");
    expect(nextButton()).toBeDisabled();

    const option = screen.getByRole("button", {
      name: /Every verse should always be interpreted/,
    });
    await userEvent.click(option);
    expect(option).toHaveAttribute("aria-pressed", "true");
    expect(nextButton()).toBeEnabled();
  });

  it("multi (Q5): disabled until at least one box is checked", async () => {
    await seedAttempt(4, {});
    render(<AssessmentFlow />);
    await screen.findByText("Question 5 of 25");
    expect(nextButton()).toBeDisabled();

    await userEvent.click(
      screen.getByRole("button", { name: "Knowing where to start" }),
    );
    expect(nextButton()).toBeEnabled();
  });
});

describe("multi deselect-to-empty", () => {
  it("re-disables Next when the last selection is removed", async () => {
    await seedAttempt(4, {});
    render(<AssessmentFlow />);
    await screen.findByText("Question 5 of 25");

    const a = screen.getByRole("button", { name: "Knowing where to start" });
    const b = screen.getByRole("button", { name: "Staying consistent" });
    await userEvent.click(a);
    await userEvent.click(b);
    expect(nextButton()).toBeEnabled();

    await userEvent.click(a);
    await userEvent.click(b);
    expect(a).toHaveAttribute("aria-pressed", "false");
    expect(nextButton()).toBeDisabled();
    expect(nextButton()).toHaveTextContent("Continue");
  });
});

describe("category ribbon", () => {
  it("shows a tick once every Bible question is answered", async () => {
    await seedAttempt(4, { 0: 0, 1: 1, 2: 1, 3: 2 });
    render(<AssessmentFlow />);
    await screen.findByText("Question 5 of 25");

    // "Bible" appears both in the ribbon (a span with an underline) and as
    // the category label above the question (a <p>).
    const ribbonItem = () =>
      screen
        .getAllByText("Bible")
        .map((el) => el.closest("span"))
        .find((el): el is HTMLSpanElement => el !== null)!;
    expect(ribbonItem().querySelector("svg")).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Applying what I read" }),
    );
    await userEvent.click(nextButton());
    await screen.findByText("Question 6 of 25");
    expect(ribbonItem().querySelector("svg")).not.toBeNull();
  });
});

describe("resume", () => {
  it("restores the stored question index and answers", async () => {
    await seedAttempt(6, { 0: 1, 1: 1, 2: 1, 3: 1, 4: [0, 2], 5: 3, 6: [1, 4] });
    render(<AssessmentFlow />);
    await screen.findByText("Question 7 of 25");
    expect(
      screen.getByRole("button", { name: "Thanking God" }),
    ).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => {
      expect(useAssessmentFlow.getState().id).toBe("test-attempt");
    });
  });
});
