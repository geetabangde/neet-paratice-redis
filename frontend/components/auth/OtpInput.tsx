"use client";

import { useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type KeyboardEvent } from "react";
import { OTP_LENGTH } from "@/lib/schemas/fields";

type OtpInputProps = {
  // The ids of the boxes are id-0, id-1 ...
  id: string;
  label: string;
  // The digits typed so far, in order. A box left empty between two digits is a space, so such a code is not valid until it is filled.
  value: string;
  onChange: (value: string) => void;
  error?: string;
  // A number that goes up every time the form is submitted. The error is then hidden while the code is typed again, and shown again at the
  // next submit, so that "Enter the 6-digit OTP." does not turn the boxes red after the first digit. Leave it out to show the error always.
  attempt?: number;
  length?: number;
  // Put the cursor in the first box when the boxes appear
  autoFocus?: boolean;
  // light: the white card of the login and signup pages. dark: the dark box of the free trial form.
  tone?: "light" | "dark";
};

const digitAt = (value: string, i: number) => (/\d/.test(value[i] ?? "") ? value[i] : "");

const boxClass = {
  light:
    "h-12 w-full min-w-0 rounded-lg border bg-white text-center text-lg font-semibold text-brand-950 outline-none focus:border-accent focus:ring-2 focus:ring-accent/30",
  dark: "h-12 w-full min-w-0 rounded-lg border bg-white/15 text-center text-lg font-semibold text-white focus:outline-2 focus:outline-accent",
};

// The OTP as one box for each digit. A digit moves the cursor on, Backspace goes back, and a whole code (pasted, or filled in by the
// phone from the SMS) is spread over the boxes. Only digits are accepted.
export default function OtpInput({ id, label, value, onChange, error: shownError, attempt, length = OTP_LENGTH, autoFocus = false, tone = "light" }: OtpInputProps) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  // The submit number at which the code was last typed in
  const [typedAt, setTypedAt] = useState(-1);
  const error = attempt !== undefined && typedAt === attempt ? undefined : shownError;
  const errorId = `${id}-error`;
  const labelId = `${id}-label`;

  useEffect(() => {
    if (autoFocus) boxes.current[0]?.focus();
  }, [autoFocus]);

  const focusBox = (i: number) => {
    const box = boxes.current[Math.max(0, Math.min(length - 1, i))];
    box?.focus();
    box?.select();
  };

  const current = () => Array.from({ length }, (_, i) => digitAt(value, i) || " ");
  const send = (chars: string[]) => {
    setTypedAt(attempt ?? 0);
    onChange(chars.join("").replace(/\s+$/, ""));
  };

  // Puts the digits into the boxes from box `start` on, and moves the cursor after the last one
  function write(start: number, digits: string) {
    const chars = current();
    let at = start;
    for (const digit of digits) {
      if (at >= length) break;
      chars[at] = digit;
      at += 1;
    }
    send(chars);
    focusBox(at);
  }

  function clear(i: number) {
    const chars = current();
    chars[i] = " ";
    send(chars);
  }

  // What comes in without a key press we can read: a whole code filled in by the phone, a paste into the box, a soft keyboard
  function onInput(i: number, event: ChangeEvent<HTMLInputElement>) {
    const digits = event.target.value.replace(/\D/g, "");
    if (!digits) return clear(i);
    // A whole code at once (filled in by the phone) replaces what is there, whichever box it landed in
    if (digits.length >= length) {
      send(Array.from({ length }, () => " "));
      return write(0, digits.slice(0, length));
    }
    const had = digitAt(value, i);
    // Typing into a box that has a digit gives two digits: the new one is the one that is not the old one
    const fresh = had && digits.length > 1 ? digits.replace(had, "") : digits;
    write(i, fresh || digits);
  }

  function onKeyDown(i: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (/^\d$/.test(event.key)) {
      event.preventDefault();
      write(i, event.key);
    } else if (event.key === "Backspace") {
      event.preventDefault();
      if (digitAt(value, i)) clear(i);
      else if (i > 0) {
        clear(i - 1);
        focusBox(i - 1);
      }
    } else if (event.key === "Delete") {
      event.preventDefault();
      clear(i);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focusBox(i - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focusBox(i + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusBox(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusBox(length - 1);
    } else if (event.key.length === 1) {
      // A letter or a sign: not part of an OTP
      event.preventDefault();
    }
  }

  function onPaste(i: number, event: ClipboardEvent<HTMLInputElement>) {
    const digits = event.clipboardData.getData("text").replace(/\D/g, "");
    event.preventDefault();
    if (!digits) return;
    // A whole code replaces what is there; a few digits go in from the box that was chosen
    if (digits.length >= length) {
      send(Array.from({ length }, () => " "));
      write(0, digits.slice(0, length));
    } else write(i, digits);
  }

  return (
    <div>
      <label id={labelId} htmlFor={`${id}-0`} className={tone === "dark" ? "text-xs text-white" : "text-xs font-medium text-slate-600"}>
        {label}
      </label>
      <div role="group" aria-labelledby={labelId} className="mt-1.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${length}, minmax(0, 1fr))` }}>
        {Array.from({ length }, (_, i) => (
          <input
            suppressHydrationWarning
            key={i}
            ref={(box) => {
              boxes.current[i] = box;
            }}
            id={`${id}-${i}`}
            name={i === 0 ? id : `${id}-${i}`}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            aria-label={`${label}, digit ${i + 1} of ${length}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            value={digitAt(value, i)}
            onChange={(event) => onInput(i, event)}
            onKeyDown={(event) => onKeyDown(i, event)}
            onPaste={(event) => onPaste(i, event)}
            onFocus={(event) => event.target.select()}
            className={`${boxClass[tone]} ${error ? "border-rose-400" : tone === "dark" ? "border-white/10" : "border-slate-300"}`}
          />
        ))}
      </div>
      {error ? (
        <p id={errorId} className={`mt-1 text-xs ${tone === "dark" ? "text-rose-300" : "text-rose-600"}`}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
