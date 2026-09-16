"use client";

import { create } from "zustand";
import { QUESTIONS } from "@/lib/assessment/questions";
import type { Answer, AnswerMap } from "@/lib/assessment/types";
import * as store from "@/lib/store/assessment";

interface FlowState {
  hydrated: boolean;
  id: string | null;
  idx: number;
  answers: AnswerMap;
  /** Load or create the in-progress attempt from IndexedDB. */
  hydrate: () => Promise<void>;
  /** Select (or toggle, for multi) an option on the current question. */
  pick: (optionIdx: number) => void;
  /** Move back/forward; persists position for resume. */
  move: (delta: number) => void;
  /** Mark the attempt complete. */
  finish: () => Promise<void>;
}

export const useAssessmentFlow = create<FlowState>((set, get) => ({
  hydrated: false,
  id: null,
  idx: 0,
  answers: {},

  hydrate: async () => {
    const row = await store.start();
    set({
      hydrated: true,
      id: row.id,
      idx: Math.min(row.idx, QUESTIONS.length - 1),
      answers: row.answers,
    });
  },

  pick: (optionIdx) => {
    const { idx, answers, id } = get();
    const q = QUESTIONS[idx];
    let value: Answer | undefined;
    if (q.type === "multi") {
      const cur = Array.isArray(answers[idx]) ? (answers[idx] as number[]) : [];
      const next = cur.includes(optionIdx)
        ? cur.filter((x) => x !== optionIdx)
        : [...cur, optionIdx];
      // Deselecting the last option clears the answer (re-disables Next).
      value = next.length ? next : undefined;
    } else {
      value = optionIdx;
    }
    const nextAnswers = { ...answers };
    if (value === undefined) delete nextAnswers[idx];
    else nextAnswers[idx] = value;
    set({ answers: nextAnswers }); // optimistic
    if (id) void store.answer(id, idx, value);
  },

  move: (delta) => {
    const { idx, id } = get();
    const next = Math.min(Math.max(idx + delta, 0), QUESTIONS.length - 1);
    if (next === idx) return;
    set({ idx: next }); // optimistic
    if (id) void store.goto(id, next);
  },

  finish: async () => {
    const { id } = get();
    if (id) await store.complete(id);
  },
}));

export function isAnswered(answers: AnswerMap, idx: number): boolean {
  const a = answers[idx];
  if (a === undefined) return false;
  return Array.isArray(a) ? a.length > 0 : true;
}
