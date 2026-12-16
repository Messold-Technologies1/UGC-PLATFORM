"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Spinner } from "@/components/ui/spinner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** One entry in the optional dropdown above the note. */
export interface ReasonPromptOption {
  value: string;
  label: string;
  /** When true, this option cannot be submitted without a note as well. */
  requiresNote?: boolean;
}

interface ReasonPromptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  label: string;
  placeholder?: string;
  confirmLabel: string;
  pendingLabel: string;
  isPending: boolean;
  /** Minimum characters required before the confirm button is enabled. */
  minLength?: number;
  /**
   * Turns the dialog into pick-one-then-optionally-explain.
   *
   * Omitted — which is how the brief-rejection and dispute callers use it —
   * the dialog stays exactly what it was: one required free-text box. Passed,
   * an option must be chosen, and the note is required only for options that
   * say so.
   *
   * An empty array means the options have not loaded yet, which disables
   * confirm rather than silently falling back to free text: submitting
   * without the reason the server now requires would just fail.
   */
  options?: ReasonPromptOption[];
  /** Shown on the dropdown. Required alongside `options`. */
  optionsLabel?: string;
  optionsPlaceholder?: string;
  /** The note is '' when the chosen option did not need one. */
  onConfirm: (note: string, optionValue?: string) => void;
}

export function ReasonPromptDialog({
  open,
  onOpenChange,
  title,
  description,
  label,
  placeholder,
  confirmLabel,
  pendingLabel,
  isPending,
  minLength = 3,
  options,
  optionsLabel,
  optionsPlaceholder = "Select a reason",
  onConfirm,
}: ReasonPromptDialogProps) {
  const [note, setNote] = useState("");
  const [option, setOption] = useState("");

  const hasOptions = options !== undefined;
  const selected = options?.find((o) => o.value === option);
  const trimmed = note.trim();

  // Without a dropdown the note is the whole answer, so it stays required.
  // With one, it is required only where the option is not an answer by
  // itself — "Other" being the case that exists today.
  const noteRequired = hasOptions ? Boolean(selected?.requiresNote) : true;
  const isValid =
    (!hasOptions || Boolean(selected)) &&
    (!noteRequired || trimmed.length >= minLength);

  function handleOpenChange(next: boolean) {
    if (!next && isPending) return;
    if (!next) {
      setNote("");
      setOption("");
    }
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={!isPending}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {hasOptions ? (
          <div className="space-y-2">
            <label
              htmlFor="reason-prompt-option"
              className="text-sm font-medium text-foreground"
            >
              {optionsLabel}
            </label>
            <Select
              value={option}
              onValueChange={setOption}
              disabled={isPending || options.length === 0}
            >
              <SelectTrigger
                id="reason-prompt-option"
                className="h-11 w-full rounded-xl"
              >
                <SelectValue placeholder={optionsPlaceholder} />
              </SelectTrigger>
              <SelectContent>
                {options.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}

        <div className="space-y-2">
          <label
            htmlFor="reason-prompt-note"
            className="text-sm font-medium text-foreground"
          >
            {label}
            {hasOptions && !noteRequired ? (
              <span className="ml-1 font-normal text-muted-foreground">
                (optional)
              </span>
            ) : null}
          </label>
          <Textarea
            id="reason-prompt-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={placeholder}
            rows={4}
            maxLength={2000}
            disabled={isPending}
            autoFocus={!hasOptions}
          />
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={!isValid || isPending}
            onClick={() => onConfirm(trimmed, selected?.value)}
          >
            {isPending ? (
              <>
                <Spinner className="size-4" aria-hidden />
                {pendingLabel}
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
