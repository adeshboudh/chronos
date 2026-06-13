import { useEffect, useRef, useState } from "react";

export interface EdtfPreview {
  display: string;
  problems: { code: string; message: string }[];
}

interface Props {
  value: string;
  onChange: (raw: string) => void;
  previewFn: (raw: string) => Promise<EdtfPreview>;
  debounceMs?: number;
}

export function EdtfInput({ value, onChange, previewFn, debounceMs = 250 }: Props) {
  const [internal, setInternal] = useState(value);
  const [preview, setPreview] = useState<EdtfPreview | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // Sync internal value when the controlled prop changes from outside
  useEffect(() => {
    setInternal(value);
  }, [value]);

  useEffect(() => {
    if (!internal) {
      setPreview(null);
      return;
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      previewFn(internal).then(setPreview);
    }, debounceMs);
    return () => clearTimeout(timer.current);
  }, [internal, debounceMs, previewFn]);

  return (
    <div className="edtf-input">
      <input
        type="text"
        value={internal}
        placeholder="e.g. 15 Aug 1947, 2600 BC, 1940s"
        onChange={(e) => {
          setInternal(e.target.value);
          onChange(e.target.value);
        }}
      />
      {preview?.display && (
        <span className="chip" data-testid="edtf-chip">
          {preview.display}
        </span>
      )}
      {preview?.problems.map((p, i) => (
        <span key={i} className="error" role="alert">
          {p.message}
        </span>
      ))}
    </div>
  );
}
