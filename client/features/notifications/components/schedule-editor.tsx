"use client";

import { useEffect, useRef, useState } from "react";
import {
  Plus,
  Trash2,
  Clock,
  AlertTriangle,
  Check,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  NotificationChannel,
  NotificationTemplateSummary,
  OffsetUnit,
  ScheduleRow,
} from "../types";
import { formatOffset, splitOffset, toMinutes } from "../types";

type DraftRow = ScheduleRow & { _key: string };

function toDraft(rows: ScheduleRow[]): DraftRow[] {
  return rows.map((row, i) => ({ ...row, _key: `${row.offsetMinutes}-${i}` }));
}

const WA_NAME_RE = /^[a-z0-9_]+$/;

export function ScheduleEditor({
  rows,
  supportsDelay,
  templates,
  saving,
  onSave,
}: {
  rows: ScheduleRow[];
  /**
   * When false the event has no relevance check, so the API refuses any row
   * with an offset. The offset field is disabled rather than letting someone
   * reach that error.
   */
  supportsDelay: boolean;
  templates: NotificationTemplateSummary[];
  saving: boolean;
  onSave: (rows: ScheduleRow[]) => Promise<void>;
}) {
  const [draft, setDraft] = useState<DraftRow[]>(() => toDraft(rows));
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );

  /** Rows mapped to the save payload: blank WhatsApp override → null. */
  const toPayload = (list: DraftRow[]): ScheduleRow[] =>
    list.map((row) => {
      const wa = (row.whatsappTemplateOverride ?? "").trim();
      return {
        offsetMinutes: row.offsetMinutes,
        channels: row.channels,
        templateOverrideId: row.templateOverrideId ?? null,
        whatsappTemplateOverride: wa === "" ? null : wa,
        isActive: row.isActive,
      };
    });

  /** Stable signature of a row set, so an unchanged draft is not re-sent. */
  const serialize = (list: DraftRow[]): string =>
    JSON.stringify(
      toPayload(list).map((r) => ({ ...r, channels: [...r.channels].sort() })),
    );

  const duplicateOffsetsOf = (list: DraftRow[]) =>
    list
      .map((r) => r.offsetMinutes)
      .filter((o, i, all) => all.indexOf(o) !== i);
  // Meta only accepts ^[a-z0-9_]+$ for a template name.
  const hasInvalidWaIn = (list: DraftRow[]) =>
    list.some((r) => {
      const name = (r.whatsappTemplateOverride ?? "").trim();
      return name !== "" && !WA_NAME_RE.test(name);
    });
  const isValidList = (list: DraftRow[]) =>
    duplicateOffsetsOf(list).length === 0 && !hasInvalidWaIn(list);

  // The last row set we have actually PERSISTED. Advanced only after a save
  // succeeds, so a failed save is never mistaken for a saved one and the next
  // edit retries it rather than the change being silently lost.
  const savedRef = useRef<string>(serialize(toDraft(rows)));
  // onSave is redefined by the parent each render; read it from a ref kept
  // current by an effect (updating a ref during render is a lint no-no).
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onSaveRef.current = onSave;
  });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One save at a time; the latest set waits its turn so saves cannot race and
  // land out of order (the replace-all endpoint makes "last write wins" right).
  const inFlightRef = useRef(false);
  const pendingRef = useRef<DraftRow[] | null>(null);
  // Monotonic source of unique keys for added rows (no impure Date.now in a
  // handler the linter cannot prove runs off-render).
  const newKeySeq = useRef(0);

  const runSave = (list: DraftRow[]) => {
    const current = serialize(list);
    if (current === savedRef.current) return; // nothing new to persist
    if (!isValidList(list)) return; // invalid sets never go to the API
    if (inFlightRef.current) {
      // A save is already running — remember the latest and send it after.
      pendingRef.current = list;
      return;
    }
    inFlightRef.current = true;
    setStatus("saving");
    void onSaveRef.current(toPayload(list)).then(
      () => {
        savedRef.current = current;
        inFlightRef.current = false;
        const queued = pendingRef.current;
        pendingRef.current = null;
        if (queued) runSave(queued);
        else setStatus("saved");
      },
      () => {
        inFlightRef.current = false;
        const queued = pendingRef.current;
        pendingRef.current = null;
        if (queued) runSave(queued);
        else setStatus("error");
      },
    );
  };

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };
  useEffect(() => clearTimer, []);

  /**
   * Apply a change and persist it. Discrete edits (a template pick, a channel,
   * the active switch, add/remove) save immediately — a 0.8s debounce was long
   * enough that a quick refresh lost the pick. Typing (the offset, the WhatsApp
   * name) is debounced so each keystroke is not its own save.
   */
  const commit = (next: DraftRow[], immediate: boolean) => {
    setDraft(next);
    clearTimer();
    if (immediate) runSave(next);
    else timerRef.current = setTimeout(() => runSave(next), 600);
  };

  const update = (key: string, patch: Partial<DraftRow>, immediate = false) =>
    commit(
      draft.map((row) => (row._key === key ? { ...row, ...patch } : row)),
      immediate,
    );

  const addRow = () =>
    commit(
      [
        ...draft,
        {
          _key: `new-${(newKeySeq.current += 1)}`,
          offsetMinutes: draft.some((r) => r.offsetMinutes === 0) ? 1440 : 0,
          channels: ["EMAIL"] as NotificationChannel[],
          isActive: true,
          templateOverrideId: null,
          whatsappTemplateOverride: null,
        },
      ],
      true,
    );

  const removeRow = (key: string) =>
    commit(
      draft.filter((r) => r._key !== key),
      true,
    );

  const toggleChannel = (row: DraftRow, channel: NotificationChannel) => {
    const next = row.channels.includes(channel)
      ? row.channels.filter((c) => c !== channel)
      : [...row.channels, channel];
    update(row._key, { channels: next }, true);
  };

  const duplicateOffsets = duplicateOffsetsOf(draft);
  const isValid = isValidList(draft);
  const retry = () => runSave(draft);

  return (
    <div className="space-y-4">
      {!supportsDelay && (
        <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            This event can only send immediately. A delayed row needs a relevance
            check in code first — otherwise the reminder would reach people who
            have already acted.
          </span>
        </p>
      )}

      <div className="space-y-3">
        {draft.map((row) => {
          const { value, unit } = splitOffset(row.offsetMinutes);
          const isDuplicate = duplicateOffsets.includes(row.offsetMinutes);
          const waValue = row.whatsappTemplateOverride ?? "";
          const waInvalid =
            waValue.trim() !== "" && !WA_NAME_RE.test(waValue.trim());

          return (
            <div
              key={row._key}
              className={`rounded-lg border p-4 ${
                isDuplicate ? "border-red-300 bg-red-50" : "border-border"
              }`}
            >
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2">
                  <Clock className="text-muted-foreground h-4 w-4" />
                  <Input
                    type="number"
                    min={0}
                    className="w-20"
                    value={value}
                    disabled={!supportsDelay}
                    onChange={(e) =>
                      update(row._key, {
                        offsetMinutes: toMinutes(
                          Math.max(0, Number(e.target.value) || 0),
                          unit,
                        ),
                      })
                    }
                  />
                  <Select
                    value={unit}
                    disabled={!supportsDelay}
                    onValueChange={(next) =>
                      update(
                        row._key,
                        { offsetMinutes: toMinutes(value, next as OffsetUnit) },
                        true,
                      )
                    }
                  >
                    <SelectTrigger className="w-28">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="minutes">minutes</SelectItem>
                      <SelectItem value="hours">hours</SelectItem>
                      <SelectItem value="days">days</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-muted-foreground w-36 text-sm">
                    {formatOffset(row.offsetMinutes)}
                  </span>
                </div>

                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={row.channels.includes("EMAIL")}
                      onCheckedChange={() => toggleChannel(row, "EMAIL")}
                    />
                    Email
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={row.channels.includes("WHATSAPP")}
                      onCheckedChange={() => toggleChannel(row, "WHATSAPP")}
                    />
                    WhatsApp
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={row.channels.includes("PUSH")}
                      onCheckedChange={() => toggleChannel(row, "PUSH")}
                    />
                    Browser
                  </label>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-end gap-4">
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">Email</span>
                  <Select
                    value={row.templateOverrideId ?? "__default"}
                    onValueChange={(next) =>
                      update(
                        row._key,
                        {
                          templateOverrideId:
                            next === "__default" ? null : next,
                        },
                        true,
                      )
                    }
                  >
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Template" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__default">
                        Use the event&rsquo;s template
                      </SelectItem>
                      {templates.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground text-xs">WhatsApp</span>
                  <Input
                    value={waValue}
                    onChange={(e) =>
                      update(row._key, {
                        whatsappTemplateOverride: e.target.value,
                      })
                    }
                    placeholder="Use the event's template"
                    aria-invalid={waInvalid}
                    className={`w-56 font-mono text-sm ${
                      waInvalid ? "border-red-400" : ""
                    }`}
                  />
                </div>

                <div className="ml-auto flex items-center gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <Switch
                      checked={row.isActive}
                      onCheckedChange={(checked) =>
                        update(row._key, { isActive: checked }, true)
                      }
                    />
                    Active
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => removeRow(row._key)}
                    aria-label="Remove row"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {row.channels.length === 0 && (
                <p className="text-muted-foreground mt-2 text-xs">
                  No channels ticked — this row will not send.
                </p>
              )}
              {waInvalid && (
                <p className="mt-2 text-xs text-red-600">
                  WhatsApp template name must match{" "}
                  <code>^[a-z0-9_]+$</code> — leave it blank to use the
                  event&rsquo;s template.
                </p>
              )}
            </div>
          );
        })}
      </div>

      {duplicateOffsets.length > 0 && (
        <p className="text-sm text-red-600">
          Two rows share the same send time. Each send time can appear only once.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" onClick={addRow}>
          <Plus className="mr-1 h-4 w-4" />
          Add a send
        </Button>

        {(status === "saving" || saving) && (
          <span className="text-muted-foreground flex items-center gap-1.5 text-xs">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Saving…
          </span>
        )}
        {status === "saved" && !saving && (
          <span className="flex items-center gap-1.5 text-xs text-green-600">
            <Check className="h-3.5 w-3.5" />
            All changes saved
          </span>
        )}
        {status === "error" && !saving && (
          <span className="flex items-center gap-2 text-xs text-red-600">
            Couldn&rsquo;t save your changes.
            <Button type="button" variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </span>
        )}
        {!isValid && (
          <span className="text-xs text-amber-600">
            Fix the errors above — those rows are not saved yet.
          </span>
        )}

        <p className="text-muted-foreground w-full text-xs">
          Each change saves on its own. Pick an Email or WhatsApp template per
          row to override the event&rsquo;s default; leave either blank to use
          it. Applies to events from now on — use Backfill to reach recent
          entities.
        </p>
      </div>
    </div>
  );
}
