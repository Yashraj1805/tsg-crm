import * as React from "react";
import { cn } from "@/lib/utils";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, value, ...props }, ref) => (
    <input
      type={type}
      // A number input handed a NUMBER value keeps a leading zero forever:
      // type 3 into a field showing 0 and it reads "03" and stays that way.
      //
      // React decides whether to touch the DOM with a loose `!=` against the
      // node's value, which is always a string. "03" != 3 coerces the string
      // to a number, so 3 != 3 is false and React concludes nothing changed --
      // even though the handler parsed "03" to 3 and state really did update.
      // Passing a string makes it a string-to-string comparison, "03" != "3",
      // and React rewrites the field as it should.
      value={type === "number" && typeof value === "number" ? String(value) : value}
      className={cn(
        "flex h-11 w-full rounded-xl border border-input bg-background px-4 py-2 text-sm shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  )
);
Input.displayName = "Input";

export { Input };
