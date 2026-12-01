"use client";

import { use, useState } from "react";
import { toast } from "sonner";
import { History, Plus, Trash2, UserCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ScheduleEditor } from "@/features/notifications/components/schedule-editor";
import { NotificationsBackLink } from "@/features/notifications/components/back-link";
import {
  useBackfillMutation,
  useNotificationEventQuery,
  useReplaceScheduleMutation,
  useSweepMutation,
  useTemplatesQuery,
  useUpdateEventMutation,
} from "@/features/notifications/hooks/use-notifications";
import {
  formatOffset,
  type ScheduleRow,
  type WhatsAppButton,
} from "@/features/notifications/types";
import Link from "next/link";

/** Pulls the useful line out of an API error without leaking a stack. */
function errorMessage(error: unknown): string {
  const body = (error as { response?: { data?: { message?: unknown } } })?.response
    ?.data?.message;
  if (typeof body === "string") return body;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

export default function NotificationEventDetailPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = use(params);
  const eventKey = decodeURIComponent(key);

  const { data: event, isLoading } = useNotificationEventQuery(eventKey);
  // Wait for templates too: the schedule editor's per-row template dropdown is
  // a Radix Select whose displayed value is the matching <SelectItem>. If it
  // mounts before the template list has loaded, a saved override has no option
  // to match and the field shows the "Use the event's template" placeholder —
  // which reads as "it reverted to default" even though the id is saved.
  const { data: templates = [], isLoading: templatesLoading } =
    useTemplatesQuery();
  const updateEvent = useUpdateEventMutation(eventKey);
  const replaceSchedule = useReplaceScheduleMutation(eventKey);
  const backfill = useBackfillMutation(eventKey);
  const sweep = useSweepMutation(eventKey);

  const [waName, setWaName] = useState<string | null>(null);
  // Local override while editing; falls back to the stored list until touched.
  const [waButtons, setWaButtons] = useState<WhatsAppButton[] | null>(null);

  if (isLoading || templatesLoading || !event) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const buttons = waButtons ?? event.whatsappButtons;
  const saveButtons = (next: WhatsAppButton[]) => {
    setWaButtons(next);
    updateEvent.mutate(
      { whatsappButtons: next },
      { onError: (error) => toast.error(errorMessage(error)) },
    );
  };

  const saveSchedule = async (rows: ScheduleRow[]) => {
    // Auto-saved by the editor, so no success toast (it shows an inline "saved"
    // status). Re-throw so the editor can flag a failure; the 422 for a delayed
    // row on an event with no relevance check carries the explanation.
    try {
      await replaceSchedule.mutateAsync(rows);
    } catch (error) {
      toast.error(errorMessage(error));
      throw error;
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <NotificationsBackLink
        href="/admin/notifications/events"
        label="All events"
      />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold">{event.label}</h1>
            <Badge variant="outline">{event.recipient.toLowerCase()}</Badge>
            {event.alwaysSend && (
              <Badge variant="secondary">Ignores opt-out</Badge>
            )}
          </div>
          <p className="text-muted-foreground mt-1 font-mono text-xs">
            {event.key}
          </p>
          {event.description && (
            <p className="text-muted-foreground mt-2 max-w-2xl text-sm">
              {event.description}
            </p>
          )}
        </div>

        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={event.isActive}
            onCheckedChange={(checked) =>
              updateEvent.mutate(
                { isActive: checked },
                {
                  onSuccess: () =>
                    toast.success(checked ? "Event on" : "Event off"),
                  onError: (error) => toast.error(errorMessage(error)),
                },
              )
            }
          />
          Active
        </label>
      </header>

      <section className="space-y-4 rounded-lg border p-5">
        <h2 className="font-medium">Templates</h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Email</label>
            <Select
              value={event.emailTemplateId ?? "__none"}
              onValueChange={(next) =>
                updateEvent.mutate(
                  { emailTemplateId: next === "__none" ? null : next },
                  {
                    onSuccess: () => toast.success("Template updated"),
                    onError: (error) => toast.error(errorMessage(error)),
                  },
                )
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Pick a template" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">
                  None — falls back to the bundled file
                </SelectItem>
                {templates.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-sm font-medium">WhatsApp</label>
            <div className="flex gap-2">
              <Input
                value={waName ?? event.whatsappTemplateName}
                onChange={(e) => setWaName(e.target.value)}
                placeholder="order_brief_submitted_for_creator"
                className="font-mono text-sm"
              />
              <Button
                variant="outline"
                disabled={waName === null || waName === event.whatsappTemplateName}
                onClick={() =>
                  updateEvent.mutate(
                    { whatsappTemplateName: waName },
                    {
                      onSuccess: () => {
                        setWaName(null);
                        toast.success("WhatsApp template updated");
                      },
                      onError: (error) => toast.error(errorMessage(error)),
                    },
                  )
                }
              >
                Save
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              The copy lives in WhatsApp Manager. This is only the approved
              template&rsquo;s name, which Meta requires to match{" "}
              <code>^[a-z0-9_]+$</code>.
            </p>

            <div className="space-y-2 pt-1">
              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={event.whatsappSendRecipientName}
                  onCheckedChange={(checked) =>
                    updateEvent.mutate(
                      { whatsappSendRecipientName: checked === true },
                      {
                        onSuccess: () => toast.success("Saved"),
                        onError: (error) => toast.error(errorMessage(error)),
                      },
                    )
                  }
                />
                <span>
                  Send the recipient&rsquo;s name as <code>{"{{1}}"}</code>
                  <span className="text-muted-foreground block text-xs">
                    Turn off when the Meta template&rsquo;s body has no{" "}
                    <code>{"{{1}}"}</code>.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 text-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={event.whatsappSendActionButton}
                  onCheckedChange={(checked) =>
                    updateEvent.mutate(
                      { whatsappSendActionButton: checked === true },
                      {
                        onSuccess: () => toast.success("Saved"),
                        onError: (error) => toast.error(errorMessage(error)),
                      },
                    )
                  }
                />
                <span>
                  Send the action link to a URL button
                  <span className="text-muted-foreground block text-xs">
                    Turn off for a template with no button, or a static one.
                  </span>
                </span>
              </label>

              <div className="space-y-2 border-t pt-3">
                <p className="text-sm font-medium">Dynamic buttons</p>
                <p className="text-muted-foreground text-xs">
                  Only for templates with more than one button, or a dynamic
                  button that isn&rsquo;t first. Each entry fills one button by
                  its position; static buttons need no entry. Leave this empty
                  to use the single-button toggle above.
                </p>
                {buttons.map((b, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <span className="text-muted-foreground text-xs">
                      Button&nbsp;#
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={9}
                      className="w-16"
                      value={b.index}
                      onChange={(e) =>
                        saveButtons(
                          buttons.map((x, j) =>
                            j === i
                              ? {
                                  ...x,
                                  index: Math.max(
                                    0,
                                    Math.min(9, Number(e.target.value) || 0),
                                  ),
                                }
                              : x,
                          ),
                        )
                      }
                    />
                    <Select
                      value={b.source}
                      onValueChange={(v) =>
                        saveButtons(
                          buttons.map((x, j) =>
                            j === i
                              ? { ...x, source: v as WhatsAppButton["source"] }
                              : x,
                          ),
                        )
                      }
                    >
                      <SelectTrigger className="w-44">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="action">Action link</SelectItem>
                        <SelectItem value="creator">
                          Creator public link
                        </SelectItem>
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove button"
                      onClick={() =>
                        saveButtons(buttons.filter((_, j) => j !== i))
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    saveButtons([
                      ...buttons,
                      { index: buttons.length, source: "action" },
                    ])
                  }
                >
                  <Plus className="mr-1 h-4 w-4" />
                  Add button
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Said here because this is where Browser gets ticked, and the copy
            is a page away. */}
        <p className="text-muted-foreground text-xs">
          Browser notifications are built from the email template above — its
          subject becomes the title, its opening line the body. Write them
          separately on the{" "}
          <Link
            href="/admin/notifications/push"
            className="underline hover:text-foreground"
          >
            Browser notifications
          </Link>{" "}
          page.
        </p>
      </section>

      <section className="space-y-4 rounded-lg border p-5">
        <div>
          <h2 className="font-medium">When to send</h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Each row is one send, measured from the moment the event happens.
          </p>
        </div>

        <ScheduleEditor
          key={event.schedule.map((r) => r.offsetMinutes).join(",")}
          rows={event.schedule}
          supportsDelay={event.supportsDelay}
          templates={templates}
          saving={replaceSchedule.isPending}
          onSave={saveSchedule}
        />
      </section>

      {event.schedule.some((row) => row.offsetMinutes > 0) && (
        <section className="space-y-3 rounded-lg border p-5">
          <div className="flex items-center gap-2">
            <History className="text-muted-foreground h-4 w-4" />
            <h2 className="font-medium">Apply a row to recent entities</h2>
          </div>
          <p className="text-muted-foreground text-sm">
            A new row only affects events from now on. This applies one to
            everything that fired in the last 7 days, timed from when it actually
            happened.
          </p>
          <div className="flex flex-wrap gap-2">
            {event.schedule
              .filter((row) => row.offsetMinutes > 0)
              .map((row) => (
                <Button
                  key={row.offsetMinutes}
                  variant="outline"
                  size="sm"
                  disabled={backfill.isPending}
                  onClick={() =>
                    backfill.mutate(
                      { offsetMinutes: row.offsetMinutes, dryRun: true },
                      {
                        onSuccess: (result) =>
                          toast.info(
                            `${result.matched} entit${
                              result.matched === 1 ? "y" : "ies"
                            } would receive “${formatOffset(row.offsetMinutes)}”`,
                            {
                              action: {
                                label: "Apply",
                                onClick: () =>
                                  backfill.mutate(
                                    { offsetMinutes: row.offsetMinutes },
                                    {
                                      onSuccess: (applied) =>
                                        toast.success(
                                          `Queued for ${applied.enqueued}`,
                                        ),
                                      onError: (error) =>
                                        toast.error(errorMessage(error)),
                                    },
                                  ),
                              },
                            },
                          ),
                        onError: (error) => toast.error(errorMessage(error)),
                      },
                    )
                  }
                >
                  {formatOffset(row.offsetMinutes)}
                </Button>
              ))}
          </div>
        </section>
      )}

      {event.canSweep && (
        <section className="space-y-3 rounded-lg border p-5">
          <div className="flex items-center gap-2">
            <UserCheck className="text-muted-foreground h-4 w-4" />
            <h2 className="font-medium">Enrol existing profiles</h2>
          </div>
          <p className="text-muted-foreground text-sm">
            Profiles that qualify from now on are enrolled automatically. This
            reaches the ones <strong>already</strong> in this state — they were
            never in the drip because it did not exist when they signed up.
          </p>
          <p className="text-muted-foreground text-sm">
            Each one is enrolled <strong>from now</strong>: it starts at stage
            one a few days out and moves through the schedule in order, exactly
            like a profile qualifying today — not a catch-up of stages it never
            received. Profiles already on the drip are skipped.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              disabled={sweep.isPending}
              onClick={() =>
                sweep.mutate(true, {
                  onSuccess: (result) => {
                    const count = result.wouldSend ?? 0;
                    if (count === 0) {
                      toast.info("No profiles are waiting to be enrolled.");
                      return;
                    }
                    toast.info(
                      `${count} profile${count === 1 ? "" : "s"} would be ` +
                        `enrolled (of ${result.scanned} scanned).`,
                      {
                        duration: 15000,
                        action: {
                          label: `Enrol ${count}`,
                          onClick: () =>
                            sweep.mutate(false, {
                              onSuccess: (sent) =>
                                toast.success(
                                  `Enrolled ${sent.enqueued ?? 0} profile(s).`,
                                ),
                              onError: (error) => toast.error(errorMessage(error)),
                            }),
                        },
                      },
                    );
                  },
                  onError: (error) => toast.error(errorMessage(error)),
                })
              }
            >
              {sweep.isPending
                ? "Checking…"
                : "Check how many would be enrolled"}
            </Button>
            <p className="text-muted-foreground text-xs">
              Nothing is sent until you confirm the number.
            </p>
          </div>
        </section>
      )}

      <section className="space-y-3 rounded-lg border p-5">
        <h2 className="font-medium">Available variables</h2>
        <p className="text-muted-foreground text-sm">
          These are what this event&rsquo;s templates may use. Anything else is
          rejected when the template is saved.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {Object.entries(event.vars).map(([name, spec]) => (
            <div
              key={name}
              className="bg-muted/40 flex items-baseline gap-2 rounded px-3 py-2 text-sm"
            >
              <code className="font-mono">{`{{${name}}}`}</code>
              <span className="text-muted-foreground truncate text-xs">
                {spec.example}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
