"use client";

import { Eye, EyeOff, Lock } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { TextField } from "@/components/ui/form-controls";
import { cn } from "@/lib/cn";

type PasswordFieldProps = Omit<ComponentProps<typeof TextField>, "type" | "leftIcon">;

// A password box with a lock icon and a button that shows or hides what is typed.
// wrapperClassName goes on the outer box, so the show / hide button stays next to the field when the field is made narrower.
export function PasswordField({ wrapperClassName, ...props }: PasswordFieldProps) {
  const [show, setShow] = useState(false);
  return (
    <div className={cn("relative", wrapperClassName)}>
      <TextField {...props} type={show ? "text" : "password"} leftIcon={<Lock className="h-4 w-4" />} />
      <button
        type="button"
        onClick={() => setShow((value) => !value)}
        aria-label={show ? `Hide ${props.label.toLowerCase()}` : `Show ${props.label.toLowerCase()}`}
        aria-pressed={show}
        className="absolute right-2 top-8 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
      >
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </div>
  );
}
