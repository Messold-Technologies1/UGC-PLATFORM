"use client";

import { useState } from "react";
import { Ban, CircleSlash, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ADMIN_FORCE_CANCELLABLE_STATUSES } from "@/features/orders/constants";
import { useForceCancelAdminOrderMutation } from "@/features/admin/hooks/use-admin-order-action-mutations";
import {
  useBanCreatorMutation,
  useCreatorBanStatusQuery,
  useUnbanCreatorMutation,
} from "@/features/admin/hooks/use-admin-creator-ban";

const MIN_REASON_LENGTH = 3;
const MAX_BAN_DAYS = 365;

interface AdminOrderRowActionsProps {
  orderId: string;
  orderStatus: string;
  creatorId: string;
  creatorName: string;
}

/**
 * The two admin-only actions that belong on an order row: end this order, and
 * ban the creator behind it.
 *
 * They live in one component because they share the same job — getting an
 * admin out of a bad order — and because both have to stop the row's own click
 * from opening the order underneath them.
 */
export function AdminOrderRowActions({
  orderId,
  orderStatus,
  creatorId,
  creatorName,
}: Readonly<AdminOrderRowActionsProps>) {
  const [cancelOpen, setCancelOpen] = useState(false);
  const [banOpen, setBanOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [banReason, setBanReason] = useState("");
  const [banDays, setBanDays] = useState("7");

  const canCancel = ADMIN_FORCE_CANCELLABLE_STATUSES.has(orderStatus);

  const cancelMutation = useForceCancelAdminOrderMutation({
    onSuccess: () => {
      setCancelOpen(false);
      setReason("");
    },
  });

  // Only asked for once the dialog is open: the answer is a count over the
  // creator's orders, and it would go stale sitting in a list of 50 rows.
  const banStatusQuery = useCreatorBanStatusQuery(creatorId, banOpen);
  const banStatus = banStatusQuery.data;

  const banMutation = useBanCreatorMutation({
    onSuccess: () => {
      setBanOpen(false);
      setBanReason("");
    },
  });
  const unbanMutation = useUnbanCreatorMutation({
    onSuccess: () => setBanOpen(false),
  });

  const parsedDays = Number.parseInt(banDays, 10);
  const daysValid =
    Number.isInteger(parsedDays) && parsedDays >= 1 && parsedDays <= MAX_BAN_DAYS;

  // Swallow the row's navigation: every control here sits inside a <tr> that
  // opens the order on click.
  const stop = (event: { stopPropagation: () => void }) =>
    event.stopPropagation();

  return (
    <div
      className="flex flex-col items-stretch gap-2"
      onClick={stop}
      onKeyDown={stop}
      role="presentation"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 justify-start gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold"
        disabled={!canCancel}
        title={
          canCancel
            ? "Cancel this order"
            : "This order is already closed, or the creator has been paid"
        }
        onClick={() => setCancelOpen(true)}
      >
        <CircleSlash className="size-3.5" />
        Cancel order
      </Button>

      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-8 justify-start gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-bold text-destructive hover:text-destructive"
        onClick={() => setBanOpen(true)}
      >
        <Ban className="size-3.5" />
        Ban creator
      </Button>

      {/* Cancel order */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent onClick={stop} className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Cancel this order</DialogTitle>
            <DialogDescription>
              The brand is credited the full amount they paid, the order closes
              as cancelled, and both sides are emailed. This cannot be undone.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor={`cancel-reason-${orderId}`}>
              Reason <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id={`cancel-reason-${orderId}`}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Why is this order being cancelled?"
              rows={4}
              maxLength={2000}
            />
            <p className="text-xs text-muted-foreground">
              Recorded on the order and shown to the brand and the creator.
            </p>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCancelOpen(false)}
            >
              Keep order
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                reason.trim().length < MIN_REASON_LENGTH ||
                cancelMutation.isPending
              }
              onClick={() =>
                cancelMutation.mutate({ orderId, reason: reason.trim() })
              }
            >
              {cancelMutation.isPending ? (
                <Loader2 className="mr-2 size-4 animate-spin" />
              ) : null}
              Cancel order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Ban creator */}
      <Dialog open={banOpen} onOpenChange={setBanOpen}>
        <DialogContent onClick={stop} className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ban {creatorName}</DialogTitle>
            <DialogDescription>
              A banned creator disappears from brand browse, their public
              profile stops resolving, and no new order can be placed with
              them. They keep access to their own account. When the ban runs
              out they return to the stage they are in now.
            </DialogDescription>
          </DialogHeader>

          {banStatusQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Checking this creator&apos;s orders…
            </div>
          ) : banStatusQuery.isError ? (
            <p className="py-4 text-sm text-destructive">
              Could not check this creator&apos;s orders. Try again.
            </p>
          ) : banStatus?.banned ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
                <p className="font-semibold text-destructive">
                  Already banned
                  {banStatus.bannedUntil
                    ? ` until ${new Date(banStatus.bannedUntil).toLocaleDateString()}`
                    : ""}
                  .
                </p>
                {banStatus.bannedReason ? (
                  <p className="mt-1 text-muted-foreground">
                    {banStatus.bannedReason}
                  </p>
                ) : null}
              </div>
            </div>
          ) : banStatus && !banStatus.canBan ? (
            <div className="space-y-3">
              <p className="text-sm font-semibold text-foreground">
                {banStatus.blockingOrders.length} order
                {banStatus.blockingOrders.length === 1 ? "" : "s"} still in
                flight. Close or cancel {banStatus.blockingOrders.length === 1 ? "it" : "them"} first.
              </p>
              <ul className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-border/60 bg-muted/30 p-3">
                {banStatus.blockingOrders.map((order) => (
                  <li key={order.id} className="text-xs">
                    <span className="font-mono font-semibold text-foreground">
                      {order.id}
                    </span>
                    <span className="text-muted-foreground">
                      {" · "}
                      {order.packageNameSnapshot}
                      {order.buyerName ? ` · ${order.buyerName}` : ""}
                      {" · "}
                      {order.status.replaceAll("_", " ").toLowerCase()}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor={`ban-days-${creatorId}`}>
                  Ban length in days <span className="text-destructive">*</span>
                </Label>
                <Input
                  id={`ban-days-${creatorId}`}
                  type="number"
                  min={1}
                  max={MAX_BAN_DAYS}
                  value={banDays}
                  onChange={(event) => setBanDays(event.target.value)}
                  className="w-32"
                />
                <p className="text-xs text-muted-foreground">
                  1 to {MAX_BAN_DAYS} days. The ban lifts on its own.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor={`ban-reason-${creatorId}`}>
                  Reason <span className="text-destructive">*</span>
                </Label>
                <Textarea
                  id={`ban-reason-${creatorId}`}
                  value={banReason}
                  onChange={(event) => setBanReason(event.target.value)}
                  placeholder="Why is this creator being banned?"
                  rows={3}
                  maxLength={2000}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setBanOpen(false)}
            >
              Close
            </Button>
            {banStatus?.banned ? (
              <Button
                type="button"
                variant="destructive"
                disabled={unbanMutation.isPending}
                onClick={() => unbanMutation.mutate(creatorId)}
              >
                {unbanMutation.isPending ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : null}
                Lift ban now
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                disabled={
                  !banStatus?.canBan ||
                  !daysValid ||
                  banReason.trim().length < MIN_REASON_LENGTH ||
                  banMutation.isPending
                }
                onClick={() =>
                  banMutation.mutate({
                    creatorId,
                    days: parsedDays,
                    reason: banReason.trim(),
                  })
                }
              >
                {banMutation.isPending ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : null}
                Ban creator
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
