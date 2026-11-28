"use client";

import { useRef, type ReactNode } from "react";

const fieldStyle = {
  width: "100%",
  padding: "8px",
  borderRadius: "6px",
  border: "1px solid var(--line)",
  background: "transparent",
  color: "inherit",
} as const;

const DEFAULT_EMOJIS = ["🎉", "✨", "🔥", "❤️", "🙌", "👋", "🎟", "📍", "⏰", "☕️"];

type RichTextareaFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  hint?: string;
  emojis?: string[] | false;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: "grid", gap: "6px" }}>
      <span style={{ fontSize: "13px", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase" }}>
        {label}
      </span>
      {children}
    </label>
  );
}

export function RichTextareaField({
  label,
  value,
  onChange,
  rows = 5,
  placeholder,
  hint,
  emojis = false,
}: RichTextareaFieldProps) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  const insert = (before: string, after = "") => {
    const field = fieldRef.current;
    if (!field) {
      onChange(`${value}${before}${after}`);
      return;
    }

    const start = field.selectionStart ?? value.length;
    const end = field.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    const cursor = start + before.length + selected.length + (selected ? after.length : 0);
    onChange(next);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(selected ? cursor : start + before.length, selected ? cursor : start + before.length);
    });
  };

  const emojiList = emojis === false ? [] : emojis ?? DEFAULT_EMOJIS;

  return (
    <Field label={label}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "8px" }}>
        <button type="button" className="ghost-button" style={{ minHeight: "32px", padding: "0 10px" }} onClick={() => insert("**", "**")}>
          Жирный
        </button>
        <button type="button" className="ghost-button" style={{ minHeight: "32px", padding: "0 10px" }} onClick={() => insert("*", "*")}>
          Курсив
        </button>
        {emojiList.map((emoji) => (
          <button
            key={emoji}
            type="button"
            className="ghost-button"
            style={{ minHeight: "32px", padding: "0 8px" }}
            onClick={() => insert(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      <textarea
        ref={fieldRef}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={rows}
        placeholder={placeholder}
        style={{ ...fieldStyle, resize: "vertical", whiteSpace: "pre-wrap", fontSize: "15px", lineHeight: 1.45 }}
      />
      {hint ? (
        <span style={{ display: "block", marginTop: "4px", fontSize: "12px", color: "var(--muted)" }}>
          {hint}
        </span>
      ) : null}
    </Field>
  );
}