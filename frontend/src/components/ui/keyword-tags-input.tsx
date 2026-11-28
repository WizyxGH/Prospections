import { useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface KeywordTagsInputProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  helperText?: string;
  className?: string;
}

export function parseKeywordTags(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw || "").split(/[,;\n]+/)) {
    const clean = part.trim().replace(/\s+/g, " ");
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

export function KeywordTagsInput({
  value,
  onChange,
  placeholder = "Ex: Product Designer, Figma...",
  helperText = "Appuyez sur Entrée ou virgule pour ajouter un tag",
  className,
}: KeywordTagsInputProps) {
  const [draft, setDraft] = useState("");
  const tags = parseKeywordTags(value);

  const commitTags = (rawTokens: string[]) => {
    const seen = new Set(tags.map((t) => t.toLowerCase()));
    const next = [...tags];
    for (const token of rawTokens) {
      const clean = token.trim().replace(/\s+/g, " ");
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        next.push(clean);
      }
    }
    onChange(next.join(", "));
  };

  const addFromDraft = (raw = draft) => {
    const parts = raw.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    if (parts.length > 0) {
      commitTags(parts);
    }
    setDraft("");
  };

  const removeTag = (index: number) => {
    const next = tags.filter((_, i) => i !== index);
    onChange(next.join(", "));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === ";") {
      e.preventDefault();
      if (draft.trim()) addFromDraft();
    } else if (e.key === "Backspace" && !draft && tags.length > 0) {
      e.preventDefault();
      removeTag(tags.length - 1);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (/[,;\n]/.test(text)) {
      e.preventDefault();
      addFromDraft(`${draft} ${text}`);
    }
  };

  return (
    <div className={cn("space-y-1", className)}>
      <div
        className="flex min-h-9 w-full flex-wrap items-center gap-1.5 rounded-md border border-input bg-background px-2 py-1 shadow-2xs transition-colors focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50"
      >
        {tags.map((tag, idx) => (
          <Badge
            key={tag}
            variant="secondary"
            className="gap-1 py-0.5 pl-2 pr-1 text-[11px] font-medium"
          >
            <span>{tag}</span>
            <button
              type="button"
              onClick={() => removeTag(idx)}
              aria-label={`Supprimer le mot-clé ${tag}`}
              className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted-foreground/20 hover:text-foreground"
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
        <input
          type="text"
          value={draft}
          onChange={(e) => {
            const val = e.target.value;
            if (val.includes(",") || val.includes(";")) {
              addFromDraft(val);
            } else {
              setDraft(val);
            }
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onBlur={() => {
            if (draft.trim()) addFromDraft();
          }}
          placeholder={tags.length === 0 ? placeholder : "Ajouter..."}
          className="min-w-[110px] flex-1 bg-transparent py-0.5 text-xs outline-none placeholder:text-muted-foreground"
        />
        {draft.trim() && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              addFromDraft();
            }}
            aria-label="Ajouter ce mot-clé"
            className="inline-flex h-5 items-center gap-0.5 rounded bg-primary/10 px-1.5 text-[10px] font-medium text-primary hover:bg-primary/20"
          >
            <Plus className="h-3 w-3" />
            Ajouter
          </button>
        )}
      </div>
      {helperText && (
        <p className="text-[11px] text-muted-foreground">{helperText}</p>
      )}
    </div>
  );
}
