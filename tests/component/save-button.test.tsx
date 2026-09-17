import { beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import SaveButton from "@/components/prayers/SaveButton";
import { db } from "@/lib/store/db";

beforeEach(async () => {
  cleanup();
  await db.delete();
  await db.open();
});

describe("prayer bookmarking without an account", () => {
  it("toggles to Saved instantly and persists to IndexedDB", async () => {
    render(<SaveButton slug="a-prayer-for-anxious-nights" accent="sage" />);
    const button = screen.getByRole("button", { name: /save/i });
    expect(button).toHaveTextContent("Save");
    expect(button).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(button);
    expect(button).toHaveTextContent("Saved");
    expect(button).toHaveAttribute("aria-pressed", "true");
    await waitFor(async () => {
      expect(
        await db.bookmarks.get("a-prayer-for-anxious-nights"),
      ).toBeTruthy();
    });
  });

  it("untoggles and removes the row", async () => {
    await db.bookmarks.put({
      slug: "a-prayer-for-anxious-nights",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    render(<SaveButton slug="a-prayer-for-anxious-nights" accent="sage" />);
    const button = screen.getByRole("button", { name: /save/i });
    await waitFor(() => expect(button).toHaveTextContent("Saved"));

    await userEvent.click(button);
    expect(button).toHaveTextContent("Save");
    await waitFor(async () => {
      expect(
        await db.bookmarks.get("a-prayer-for-anxious-nights"),
      ).toBeUndefined();
    });
  });
});
