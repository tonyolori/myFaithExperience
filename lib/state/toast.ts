"use client";

import { create } from "zustand";

interface ToastState {
  message: string | null;
  /** Optional link rendered after the message. */
  link: { href: string; label: string } | null;
  show: (message: string, link?: { href: string; label: string }) => void;
  dismiss: () => void;
}

let timer: ReturnType<typeof setTimeout> | null = null;

export const useToast = create<ToastState>((set) => ({
  message: null,
  link: null,
  show: (message, link) => {
    set({ message, link: link ?? null });
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => set({ message: null, link: null }), 5000);
  },
  dismiss: () => {
    if (timer) clearTimeout(timer);
    set({ message: null, link: null });
  },
}));
