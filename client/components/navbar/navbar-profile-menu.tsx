"use client";

import { useState } from "react";
import { Bell, LogOut, Shield, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import Link from "next/link";

import { cn } from "@/lib/utils";
import {
  accountMenuGlassPanel,
  accountMenuItemClass,
  accountMenuItemLogoutClass,
} from "@/components/navbar/account-menu-styles";
import {
  getDisplayNameFromUser,
  getInitialsFromUser,
} from "@/lib/account-user";
import { Spinner } from "@/components/ui/spinner";
import {
  resolveActiveWorkspace,
  workspaceAccountHref,
  workspaceNotificationsHref,
} from "@/features/auth/lib/workspace-menu";
import { useAuth } from "@/providers/auth-provider";
import { ChangePasswordDialog } from "@/features/auth/components/change-password-dialog";
import { WorkspaceSwitcherMenuItem } from "@/features/agency/components/workspace-switcher-menu-item";

export function NavbarProfileMenu({
  onNavigate,
  className,
  compact = false,
}: {
  onNavigate?: () => void;
  className?: string;
  /**
   * Drop the display name below `xl`, leaving the avatar alone. The navbar
   * sets this for the eight-destination brand/agency navs, which need that
   * width to keep every link on the row between 1024px and 1279px.
   */
  compact?: boolean;
}) {
  const { user, logout, isLoggingOut } = useAuth();
  const pathname = usePathname();

  if (!user) return null;

  const display = getDisplayNameFromUser(user);
  const initials = getInitialsFromUser(user);
  const activeWorkspace = resolveActiveWorkspace(pathname, user);
  const profileHref =
    activeWorkspace === "BRAND" ||
    activeWorkspace === "AGENCY" ||
    activeWorkspace === "CREATOR"
      ? workspaceAccountHref(activeWorkspace)
      : workspaceAccountHref("CREATOR");
  const notificationsHref =
    activeWorkspace === "BRAND" ||
    activeWorkspace === "AGENCY" ||
    activeWorkspace === "CREATOR"
      ? workspaceNotificationsHref(activeWorkspace)
      : workspaceNotificationsHref("CREATOR");
  const isBrandPath =
    pathname === "/brand/settings/profile" || pathname.startsWith("/brand/");
  const isAgencyPath =
    pathname === "/agency/settings/profile" || pathname.startsWith("/agency/");
  const isCreatorPath =
    pathname === "/creator/account" || pathname.startsWith("/creator/");
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const showPasswordSecurity =
    !pathname.startsWith("/admin") &&
    (isBrandPath ||
      isAgencyPath ||
      isCreatorPath ||
      activeWorkspace === "BRAND" ||
      activeWorkspace === "AGENCY" ||
      activeWorkspace === "CREATOR");

  const wrapNavigate = (fn?: () => void) => () => {
    onNavigate?.();
    fn?.();
  };

  if (onNavigate) {
    return (
      <>
        <div className={cn("space-y-1", className)}>
          <div
            className={cn(
              "mb-2 flex items-center gap-3 rounded-xl px-3 py-2.5",
              accountMenuGlassPanel,
            )}
          >
            <span
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-full",
                "border border-border/60 bg-background/40 backdrop-blur-sm",
              )}
              aria-hidden
            >
              <span className="text-sm font-semibold text-muted-foreground">
                {initials}
              </span>
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {display}
              </p>
            </div>
          </div>
          {!pathname.startsWith("/admin") && (
            <>
              <div
                className={cn(
                  "space-y-0.5 rounded-xl p-1",
                  accountMenuGlassPanel,
                )}
              >
                <WorkspaceSwitcherMenuItem />
                <Link
                  href={profileHref}
                  className={cn(
                    accountMenuItemClass,
                    "w-full",
                    pathname === profileHref &&
                      "bg-accent/80 text-accent-foreground",
                  )}
                  onClick={wrapNavigate()}
                >
                  <UserRound className="size-4 shrink-0" aria-hidden />
                  Profile
                </Link>
                <Link
                  href={notificationsHref}
                  className={cn(accountMenuItemClass, "w-full")}
                  onClick={wrapNavigate()}
                >
                  <Bell className="size-4 shrink-0" aria-hidden />
                  Notifications
                </Link>
                {showPasswordSecurity ? (
                  <button
                    type="button"
                    className={cn(accountMenuItemClass, "w-full text-left")}
                    onClick={wrapNavigate(() => setPasswordDialogOpen(true))}
                  >
                    <Shield className="size-4 shrink-0" aria-hidden />
                    Password &amp; security
                  </button>
                ) : null}
              </div>
            </>
          )}
          <div
            className={cn("space-y-0.5 rounded-xl p-1", accountMenuGlassPanel)}
          >
            <button
              type="button"
              disabled={isLoggingOut}
              onClick={wrapNavigate(() => void logout())}
              className={cn(
                accountMenuItemLogoutClass,
                "text-left",
                isLoggingOut && "pointer-events-none opacity-60",
              )}
            >
              {isLoggingOut ? (
                <Spinner className="size-4 shrink-0" aria-hidden />
              ) : (
                <LogOut className="size-4 shrink-0" />
              )}
              {isLoggingOut ? "Logging out…" : "Log out"}
            </button>
          </div>
        </div>
        <ChangePasswordDialog
          open={passwordDialogOpen}
          onOpenChange={setPasswordDialogOpen}
        />
      </>
    );
  }

  return (
    <>
      <div className={cn("relative", className)}>
        <div className="group relative">
          <button
            type="button"
            className={cn(
              "flex h-9 shrink-0 items-center justify-center gap-2 rounded-full pl-1",
              compact ? "pr-1 xl:pr-3" : "pr-3",
              "border border-border/60 bg-background/50 backdrop-blur-md backdrop-saturate-125",
              "text-muted-foreground transition-colors",
              "hover:bg-background/70 dark:hover:bg-background/40",
              "group-hover:text-primary",
              "outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            )}
            aria-haspopup="menu"
            aria-label={`Account menu (${display})`}
          >
            <span className="flex size-7 items-center justify-center rounded-full bg-muted/80 text-xs font-semibold">
              {initials}
            </span>
            <span
              className={cn(
                "text-sm font-medium max-w-30 truncate",
                compact && "hidden xl:inline",
              )}
            >
              {display}
            </span>
          </button>

          <div
            className={cn(
              "absolute right-0 top-full z-50 pt-2",
              "invisible opacity-0 transition-[opacity,visibility] duration-150",
              "group-hover:visible group-hover:opacity-100",
              "group-focus-within:visible group-focus-within:opacity-100",
            )}
            role="menu"
            aria-label="Account actions"
          >
            <div
              className={cn(
                "min-w-60 flex flex-col overflow-hidden rounded-2xl",
                "bg-background/95 dark:bg-background/80",
                "backdrop-blur-2xl backdrop-saturate-[1.2]",
                "border border-white/50 dark:border-white/20",
                "shadow-xl",
              )}
            >
              <div className={cn("p-1")}>
                {!pathname.startsWith("/admin") && (
                  <>
                    <WorkspaceSwitcherMenuItem />
                    <Link
                      href={profileHref}
                      role="menuitem"
                      className={cn(
                        accountMenuItemClass,
                        "w-full",
                        pathname === profileHref &&
                          "bg-accent/80 text-accent-foreground",
                      )}
                    >
                      <UserRound className="size-4" aria-hidden />
                      Profile
                    </Link>
                    <Link
                      href={notificationsHref}
                      role="menuitem"
                      className={cn(accountMenuItemClass, "w-full")}
                    >
                      <Bell className="size-4" aria-hidden />
                      Notifications
                    </Link>
                    {showPasswordSecurity ? (
                      <button
                        type="button"
                        role="menuitem"
                        className={cn(accountMenuItemClass, "w-full text-left")}
                        onClick={() => setPasswordDialogOpen(true)}
                      >
                        <Shield className="size-4" aria-hidden />
                        Password &amp; security
                      </button>
                    ) : null}
                  </>
                )}
                <div
                  className="my-1 h-px bg-border/60"
                  role="separator"
                  aria-hidden
                />
                <button
                  type="button"
                  role="menuitem"
                  disabled={isLoggingOut}
                  onClick={() => void logout()}
                  className={cn(
                    accountMenuItemLogoutClass,
                    "w-full text-left",
                    isLoggingOut && "pointer-events-none opacity-60",
                  )}
                >
                  {isLoggingOut ? (
                    <Spinner className="size-4 shrink-0" aria-hidden />
                  ) : (
                    <LogOut className="size-4 shrink-0" />
                  )}
                  {isLoggingOut ? "Logging out…" : "Log out"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
      <ChangePasswordDialog
        open={passwordDialogOpen}
        onOpenChange={setPasswordDialogOpen}
      />
    </>
  );
}
