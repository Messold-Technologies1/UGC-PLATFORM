"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Variable } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { NotificationsBackLink } from "@/features/notifications/components/back-link";
import {
  useCustomVariablesQuery,
  useCreateCustomVariableMutation,
  useUpdateCustomVariableMutation,
  useDeleteCustomVariableMutation,
} from "@/features/notifications/hooks/use-notifications";
import type { CustomVariable } from "@/features/notifications/types";

/** Pulls the useful line out of an API error without leaking a stack. */
function errorMessage(error: unknown): string {
  const body = (error as { response?: { data?: { message?: unknown } } })
    ?.response?.data?.message;
  if (typeof body === "string") return body;
  if (Array.isArray(body) && typeof body[0] === "string") return body[0];
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

const NAME_RE = /^[a-zA-Z][a-zA-Z0-9_]*$/;

export default function CustomVariablesPage() {
  const { data: variables = [], isLoading } = useCustomVariablesQuery();
  const createMut = useCreateCustomVariableMutation();
  const updateMut = useUpdateCustomVariableMutation();
  const deleteMut = useDeleteCustomVariableMutation();

  const [editing, setEditing] = useState<CustomVariable | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <div className="mx-auto max-w-3xl space-y-8 p-6">
      <NotificationsBackLink href="/admin/notifications" label="Notifications" />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Variable className="text-muted-foreground h-5 w-5" />
            <h1 className="text-2xl font-semibold">Custom variables</h1>
          </div>
          <p className="text-muted-foreground mt-1 max-w-xl text-sm">
            Reusable values you can drop into any email template with{" "}
            <code className="font-mono">{"{{name}}"}</code>. The same value is
            rendered for every recipient. An event&rsquo;s own variable always
            wins if it shares a name.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="mr-1 h-4 w-4" />
          Add variable
        </Button>
      </header>

      {isLoading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : variables.length === 0 ? (
        <div className="text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm">
          No custom variables yet. Add one — for example{" "}
          <code className="font-mono">support_email</code> — and use it in any
          template body.
        </div>
      ) : (
        <ul className="divide-y rounded-lg border">
          {variables.map((v) => (
            <li
              key={v.id}
              className="flex items-start justify-between gap-4 p-4"
            >
              <div className="min-w-0">
                <code className="bg-muted rounded px-1.5 py-0.5 font-mono text-sm">
                  {`{{${v.name}}}`}
                </code>
                <p className="mt-1.5 truncate text-sm">{v.value}</p>
                {v.description && (
                  <p className="text-muted-foreground mt-0.5 truncate text-xs">
                    {v.description}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Edit"
                  onClick={() => setEditing(v)}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete"
                  disabled={deleteMut.isPending}
                  onClick={() => {
                    if (
                      !window.confirm(
                        `Delete {{${v.name}}}? Templates using it will fail to render it.`,
                      )
                    ) {
                      return;
                    }
                    deleteMut.mutate(v.id, {
                      onSuccess: () => toast.success("Variable deleted"),
                      onError: (e) => toast.error(errorMessage(e)),
                    });
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {creating && (
        <VariableDialog
          title="Add a custom variable"
          saving={createMut.isPending}
          onClose={() => setCreating(false)}
          onSubmit={(form) =>
            createMut.mutate(form, {
              onSuccess: () => {
                toast.success("Variable added");
                setCreating(false);
              },
              onError: (e) => toast.error(errorMessage(e)),
            })
          }
        />
      )}

      {editing && (
        <VariableDialog
          title={`Edit {{${editing.name}}}`}
          nameLocked={editing.name}
          initial={editing}
          saving={updateMut.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(form) =>
            updateMut.mutate(
              {
                id: editing.id,
                payload: { value: form.value, description: form.description },
              },
              {
                onSuccess: () => {
                  toast.success("Variable updated");
                  setEditing(null);
                },
                onError: (e) => toast.error(errorMessage(e)),
              },
            )
          }
        />
      )}
    </div>
  );
}

function VariableDialog({
  title,
  initial,
  nameLocked,
  saving,
  onClose,
  onSubmit,
}: {
  title: string;
  initial?: CustomVariable;
  /** When set, the name is fixed (edit mode) — it is already used in templates. */
  nameLocked?: string;
  saving: boolean;
  onClose: () => void;
  onSubmit: (form: {
    name: string;
    value: string;
    description?: string | null;
  }) => void;
}) {
  const [name, setName] = useState(nameLocked ?? "");
  const [value, setValue] = useState(initial?.value ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");

  const nameValid = Boolean(nameLocked) || NAME_RE.test(name);
  const canSave = nameValid && value.trim().length > 0 && !saving;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Use it in any template body as{" "}
            <code className="font-mono">
              {`{{${nameLocked || name || "name"}}}`}
            </code>
            .
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cv-name">Name</Label>
            <Input
              id="cv-name"
              value={nameLocked ?? name}
              disabled={Boolean(nameLocked)}
              onChange={(e) => setName(e.target.value)}
              placeholder="support_email"
              className="font-mono"
            />
            {!nameLocked && name.length > 0 && !nameValid && (
              <p className="text-xs text-red-600">
                Start with a letter; letters, numbers and underscores only.
              </p>
            )}
            {nameLocked && (
              <p className="text-muted-foreground text-xs">
                The name can&rsquo;t change — it&rsquo;s already used in
                templates. Delete and recreate to rename.
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cv-value">Value</Label>
            <Textarea
              id="cv-value"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="help@gocollab.io"
              rows={2}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cv-desc">Description (optional)</Label>
            <Input
              id="cv-desc"
              value={description ?? ""}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Shown here only; never rendered."
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            disabled={!canSave}
            onClick={() =>
              onSubmit({
                name: nameLocked ?? name.trim(),
                value,
                description: description.trim() || null,
              })
            }
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
