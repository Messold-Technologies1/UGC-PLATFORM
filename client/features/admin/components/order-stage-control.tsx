"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useSetAdminOrderStageMutation } from "../hooks/use-admin-order-action-mutations";
import type { OrderStageChangeDto } from "../types";
import {
  ADMIN_STAGE_OPTIONS,
  isStageRollback,
  stageChangeBlockedReason,
  stageChangeConsequences,
  stageLabel,
  stageTransitionBlockedReason,
  type AdminSettableStage,
} from "../lib/order-stage-options";

interface OrderStageControlProps {
  orderId: string;
  status: string;
  requiresPhysicalProductShipment?: boolean | null;
  /** Hand-made moves already made on this order, newest first. */
  history?: OrderStageChangeDto[];
}

/** Today as YYYY-MM-DD, the format the dispatch-date field and API both take. */
function todayYmd(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** A past move's moment, in the one format the admin pages use for dates. */
function formatStageMoment(value: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value));
  } catch {
    return value;
  }
}

/**
 * Support's stage control: one dropdown over the shipping stretch of an order,
 * with a confirmation that says what the move will do before it does it.
 *
 * Every stage is listed, including the ones that cannot be set from here, each
 * with the reason and — where one exists — the name of the button that does
 * the job instead. A dropdown that silently omitted two thirds of the journey
 * would read as broken, and support would go back to editing the database.
 */
export function OrderStageControl({
  orderId,
  status,
  requiresPhysicalProductShipment,
  history,
}: OrderStageControlProps) {
  const [target, setTarget] = useState<AdminSettableStage | null>(null);
  const [notify, setNotify] = useState(true);
  const [courierName, setCourierName] = useState("");
  const [trackingId, setTrackingId] = useState("");
  const [dispatchDate, setDispatchDate] = useState(todayYmd());

  const mutation = useSetAdminOrderStageMutation();
  const blocked = stageChangeBlockedReason({
    status,
    requiresPhysicalProductShipment,
  });

  function openFor(next: AdminSettableStage) {
    setTarget(next);
    setNotify(true);
    setCourierName("");
    setTrackingId("");
    setDispatchDate(todayYmd());
  }

  function close() {
    if (mutation.isPending) return;
    setTarget(null);
  }

  const needsShipping = target === "PRODUCT_SHIPPED";
  const rollback = target ? isStageRollback(status, target) : false;
  const canConfirm =
    !mutation.isPending &&
    (!needsShipping || (courierName.trim().length > 0 && !!dispatchDate));

  function confirm() {
    if (!target) return;
    mutation.mutate(
      {
        orderId,
        status: target,
        // A rollback is silent whatever the switch says — the server refuses
        // to invent a "never mind" mail — so send the honest value.
        notify: rollback ? false : notify,
        ...(needsShipping
          ? {
              courierName: courierName.trim(),
              trackingId: trackingId.trim() || undefined,
              dispatchDate,
            }
          : {}),
      },
      { onSuccess: () => setTarget(null) },
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border border-border/50 bg-muted/20 p-3 dark:border-border/10">
      <div>
        <p className="text-[11px] font-black uppercase tracking-[0.12em] text-muted-foreground">
          Order stage
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          Currently{" "}
          <span className="font-semibold text-foreground">
            {stageLabel(status)}
          </span>
        </p>
      </div>

      {blocked ? (
        <p className="rounded-xl border border-border/60 bg-background/60 p-3 text-xs leading-relaxed text-muted-foreground">
          {blocked}
        </p>
      ) : (
        <>
          <Select
            value=""
            onValueChange={(value) => openFor(value as AdminSettableStage)}
          >
            <SelectTrigger className="h-10 w-full rounded-xl">
              <SelectValue placeholder="Move to another stage…" />
            </SelectTrigger>
            <SelectContent>
              {ADMIN_STAGE_OPTIONS.map((option) => {
                const isCurrent = option.status === status;
                // A settable stage can still be out of reach from where this
                // order stands — the shipping stretch and acceptance do not
                // reach each other — so the row says which it is.
                const unreachable =
                  option.settable && !isCurrent
                    ? stageTransitionBlockedReason({
                        from: status,
                        to: option.status,
                        requiresPhysicalProductShipment,
                      })
                    : null;
                const reason = isCurrent
                  ? "Current stage"
                  : (option.blockedReason ?? unreachable ?? undefined);
                return (
                  <SelectItem
                    key={option.status}
                    value={option.status}
                    disabled={!option.settable || isCurrent || !!unreachable}
                  >
                    <span className="flex flex-col items-start">
                      <span>{option.label}</span>
                      {reason ? (
                        <span className="text-[11px] text-muted-foreground">
                          {reason}
                        </span>
                      ) : null}
                    </span>
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Moves the brand and creator with it, and sends the same mail and
            WhatsApp the normal flow sends.
          </p>
        </>
      )}

      {history?.length ? (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <p className="text-[11px] font-black uppercase tracking-[0.12em] text-muted-foreground">
            Moved by hand
          </p>
          <ul className="space-y-2">
            {history.map((entry) => (
              <li key={entry.id} className="text-[11px] leading-relaxed">
                <p className="font-semibold text-foreground">
                  {stageLabel(entry.fromStatus)} → {stageLabel(entry.toStatus)}
                </p>
                <p className="text-muted-foreground">
                  {formatStageMoment(entry.createdAt)}
                  {entry.actor ? ` · ${entry.actor.name}` : ""}
                  {entry.notified ? " · notified" : " · silent"}
                </p>
                {entry.cleared.length ? (
                  <p className="text-muted-foreground">
                    Cleared {entry.cleared.join(", ")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Dialog open={target !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent showCloseButton={!mutation.isPending}>
          <DialogHeader>
            <DialogTitle>
              Move to {target ? stageLabel(target) : ""}?
            </DialogTitle>
            <DialogDescription>
              This order goes from{" "}
              <span className="font-semibold text-foreground">
                {stageLabel(status)}
              </span>{" "}
              to{" "}
              <span className="font-semibold text-foreground">
                {target ? stageLabel(target) : ""}
              </span>{" "}
              for the brand and the creator.
            </DialogDescription>
          </DialogHeader>

          {target ? (
            <div className="space-y-4">
              <ul className="space-y-1.5 rounded-xl border border-border/60 bg-muted/30 p-3 text-xs leading-relaxed text-muted-foreground">
                {stageChangeConsequences(status, target).map((line) => (
                  <li key={line}>• {line}</li>
                ))}
              </ul>

              {needsShipping ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="stage-courier">Courier *</Label>
                    <Input
                      id="stage-courier"
                      value={courierName}
                      placeholder="BlueDart"
                      disabled={mutation.isPending}
                      onChange={(e) => setCourierName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="stage-tracking">Tracking ID</Label>
                    <Input
                      id="stage-tracking"
                      value={trackingId}
                      placeholder="AWB123456789"
                      disabled={mutation.isPending}
                      onChange={(e) => setTrackingId(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="stage-dispatch">Dispatch date *</Label>
                    <Input
                      id="stage-dispatch"
                      type="date"
                      value={dispatchDate}
                      disabled={mutation.isPending}
                      onChange={(e) => setDispatchDate(e.target.value)}
                    />
                  </div>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    The creator&apos;s shipping mail prints the courier and the
                    date, which is why they are required.
                  </p>
                </div>
              ) : null}

              {rollback ? (
                <p className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-700 dark:text-amber-400">
                  Nothing is sent for a move backwards — there is no
                  &ldquo;never mind&rdquo; mail. Tell them yourself if they
                  have already heard from us.
                </p>
              ) : (
                <div className="flex items-start justify-between gap-4 rounded-xl border border-border/60 bg-background/60 p-3">
                  <div>
                    <p className="text-sm font-semibold text-foreground">
                      Notify brand and creator
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      {notify
                        ? "Sends the same mail and WhatsApp this stage normally sends."
                        : "Nothing goes out. Their pages update when they next load."}
                    </p>
                  </div>
                  <Switch
                    checked={notify}
                    disabled={mutation.isPending}
                    onCheckedChange={setNotify}
                    aria-label="Notify brand and creator"
                  />
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              className="rounded-xl"
              disabled={mutation.isPending}
              onClick={close}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="rounded-xl"
              disabled={!canConfirm}
              onClick={confirm}
            >
              {mutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              {mutation.isPending ? "Moving…" : "Move stage"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
