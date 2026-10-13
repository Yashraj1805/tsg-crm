"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="top-center"
      expand
      richColors
      closeButton
      gap={10}
      toastOptions={{
        duration: 4500,
        classNames: {
          toast:
            "flex w-[min(92vw,380px)] items-start gap-3 rounded-xl border bg-background p-4 text-foreground shadow-lg",
          content: "flex-1 min-w-0",
          title: "text-sm font-semibold leading-snug break-words",
          description:
            "mt-1 text-sm leading-snug text-muted-foreground whitespace-normal break-words",
          icon: "mt-0.5 shrink-0",
          actionButton: "shrink-0",
          cancelButton: "shrink-0",
          closeButton: "shrink-0",
        },
      }}
    />
  );
}
