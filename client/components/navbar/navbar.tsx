"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { motion, useScroll, useMotionValueEvent } from "framer-motion";
import {
  Menu,
  X,
  User,
  Moon,
  Sun,
  Info,
  Users,
  ShoppingCart,
  Briefcase,
  FileText,
  ChevronDown,
  MessageSquare,
  Building2,
  Handshake,
  Heart,
  Wallet,
  CalendarClock,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { NavbarProfileMenu } from "@/components/navbar/navbar-profile-menu";
import { NotificationDropdown } from "@/components/navbar/notification-dropdown";
import { useAuth } from "@/providers/auth-provider";
import { useWalletBalance } from "@/features/wallet/hooks";
import type { AuthUser } from "@/features/auth/hooks/use-me-query";
import { resolveCreatorOnboardingPath } from "@/features/auth/lib/resolve-creator-onboarding-path";
import { SITE_NAME } from "@/config/site";
import { adminNavItemsFor } from "@/components/admin/admin-nav-items";

const CREATOR_UNDER_REVIEW_PATH = "/creator/under-review";
const CREATOR_NAV_GATED_HREFS = new Set([
  "/creator/orders",
  "/creator/messages",
  // An unlisted creator has no audience — the brand feed filters them out —
  // so sending them to the under-review page beats letting them post into
  // nothing.
  "/creator/events",
]);

interface NavItem {
  href?: string;
  label: string;
  icon: LucideIcon;
  /** Stable anchor id for product tours (Onborda). */
  tourId?: string;
  match?: (p: string) => boolean;
  children?: {
    href: string;
    label: string;
    icon: LucideIcon;
    description: string;
  }[];
}

const roleConfigs: Record<string, NavItem[]> = {
  brand: [
    {
      href: "/brand/creators",
      label: "Creators",
      icon: Users,
      tourId: "nav-brand-creators",
    },
    {
      href: "/brand/events",
      label: "Events",
      icon: CalendarClock,
      tourId: "nav-brand-events",
    },
    {
      href: "/brand/orders",
      label: "Orders",
      icon: ShoppingCart,
      tourId: "nav-brand-orders",
    },
    {
      href: "/brand/messages",
      label: "Messages",
      icon: MessageSquare,
      tourId: "nav-brand-messages",
    },
    {
      href: "/brand/briefs/create",
      label: "Briefs",
      icon: FileText,
      tourId: "nav-brand-briefs",
    },
    {
      href: "/brand/wishlists",
      label: "Wishlists",
      icon: Heart,
      tourId: "nav-brand-wishlists",
    },
    {
      href: "/brand/credits",
      label: "Credits",
      icon: Wallet,
      tourId: "nav-brand-credits",
    },
    {
      href: "/brand/agencies",
      label: "Agencies",
      icon: Handshake,
      tourId: "nav-brand-agencies",
    },
  ],
  agency: [
    {
      href: "/agency/creators",
      label: "Creators",
      icon: Users,
      tourId: "nav-brand-creators",
    },
    {
      href: "/agency/events",
      label: "Events",
      icon: CalendarClock,
      tourId: "nav-agency-events",
    },
    {
      href: "/agency/orders",
      label: "Orders",
      icon: ShoppingCart,
      tourId: "nav-brand-orders",
    },
    {
      href: "/agency/messages",
      label: "Messages",
      icon: MessageSquare,
      tourId: "nav-brand-messages",
    },
    {
      href: "/agency/briefs/create",
      label: "Briefs",
      icon: FileText,
      tourId: "nav-brand-briefs",
    },
    {
      href: "/agency/wishlists",
      label: "Wishlists",
      icon: Heart,
      tourId: "nav-brand-wishlists",
    },
    {
      href: "/agency/credits",
      label: "Credits",
      icon: Wallet,
      tourId: "nav-brand-credits",
    },
    {
      href: "/agency/brands",
      label: "Brands",
      icon: Building2,
      tourId: "nav-agency-brands",
    },
  ],
  creator: [
    {
      href: "/creator/orders",
      label: "Orders",
      icon: ShoppingCart,
      tourId: "nav-creator-orders",
    },
    {
      href: "/creator/messages",
      label: "Messages",
      icon: MessageSquare,
      tourId: "nav-creator-messages",
    },
    {
      href: "/creator/account",
      label: "Profile",
      icon: User,
      tourId: "nav-creator-profile",
    },
    {
      href: "/creator/events",
      label: "Events",
      icon: CalendarClock,
      tourId: "nav-creator-events",
    },
  ],
};

/** Spendable credit, as the Credits page writes it: whole rupees, en-IN. */
function formatCredits(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
}

function getNavItems(pathname: string, user: AuthUser | null): NavItem[] {
  const segment = pathname.split("/")[1];
  // Agency users reuse some /brand routes (orders, messages, etc.). Keep the
  // agency nav so "Creators" stays on /agency/creators instead of /brand/creators.
  const isAgencyUser =
    user?.primaryRole === "AGENCY" ||
    Boolean(user?.hasAgencyProfile && !user?.hasBrandProfile);
  const navSegment =
    isAgencyUser && (segment === "brand" || segment === "agency")
      ? "agency"
      : segment;
  // Admin's destinations live in components/admin/admin-nav-items.ts, shared
  // with the sidebar that renders them on desktop. The navbar still needs the
  // flat list for its mobile menu, which stays the one hamburger on small
  // screens (the sidebar is lg-only).
  if (navSegment === "admin") {
    return adminNavItemsFor(Boolean(user?.canManageAdmins));
  }

  // Copy so role config arrays are never mutated across renders.
  let items = [...(roleConfigs[navSegment] ?? [])];

  // While the creator is waiting on review, Orders / Messages / Portfolio all
  // land on the under-review screen instead of the locked workspace routes.
  // Keep a distinct `from` query per item so React/Next keys & hrefs stay unique.
  if (
    navSegment === "creator" &&
    user &&
    resolveCreatorOnboardingPath(user) === CREATOR_UNDER_REVIEW_PATH
  ) {
    items = items.map((item) => {
      if (!item.href || !CREATOR_NAV_GATED_HREFS.has(item.href)) return item;
      const from = item.href.replace("/creator/", "");
      return {
        ...item,
        href: `${CREATOR_UNDER_REVIEW_PATH}?from=${from}`,
        // Under-review isn't a real Orders/Messages/Portfolio page — don't
        // highlight every gated item as active.
        match: () => false,
      };
    });
  }

  return items;
}

function isNavItemActive(pathname: string, item: NavItem): boolean {
  if (item.match) return item.match(pathname);
  if (item.href && pathname === item.href) return true;
  if (item.href && item.href.length > 1 && pathname.startsWith(`${item.href}/`))
    return true;
  if (
    item.children?.some(
      (child) =>
        pathname === child.href ||
        (child.href.length > 1 && pathname.startsWith(`${child.href}/`)),
    )
  )
    return true;
  return false;
}

const guestPill = "font-heading rounded-full px-3.5 sm:px-4";

function GuestLoginMenu({
  onNavigate,
  triggerClassName,
}: {
  onNavigate?: () => void;
  triggerClassName?: string;
}) {
  // Unified login: one screen for creators and brands (role detected from the
  // email), so this is a single link rather than a role-split dropdown.
  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className={cn(guestPill, triggerClassName)}
    >
      <Link href="/login" prefetch onClick={onNavigate}>
        Log in
      </Link>
    </Button>
  );
}

function GuestAudienceNav({
  onNavigate,
  className,
}: {
  onNavigate?: () => void;
  className?: string;
}) {
  const pathname = usePathname();
  const audienceLinkClass = (href: string) =>
    cn(
      "relative flex items-center whitespace-nowrap px-3 py-1.5 text-sm font-medium transition-colors rounded-full font-heading",
      pathname === href
        ? "text-primary bg-primary/10"
        : "text-muted-foreground hover:bg-accent hover:text-foreground",
    );

  return (
    <nav className={cn("flex items-center gap-1", className)}>
      <Link
        href="/creators"
        prefetch
        onClick={onNavigate}
        className={audienceLinkClass("/creators")}
      >
        For Creators
      </Link>
      <Link
        href="/brands"
        prefetch
        onClick={onNavigate}
        className={audienceLinkClass("/brands")}
      >
        For Brands/Agencies
      </Link>
    </nav>
  );
}

export function Navbar({ className }: { className?: string } = {}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isAuthenticated, isLoading, user } = useAuth();
  const pathname = usePathname();

  const isPendingCreator = !!(
    user?.hasCreatorProfile && !user?.roles?.includes("CREATOR")
  );

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  const navItems = getNavItems(pathname || "", user);
  // Only buyers have a wallet, and having the Credits destination is exactly
  // what makes someone a buyer — so it gates the request. A creator or admin
  // nav never fires it (the endpoint would 403 them). The query key is shared
  // with the Credits page, so the two always show the same number and the
  // navbar updates for free whenever that page refetches.
  const creditsHref = navItems.find((item) =>
    item.href?.endsWith("/credits"),
  )?.href;
  const { data: creditsBalance, refetch: refetchCredits } =
    useWalletBalance(Boolean(creditsHref));
  // The navbar sits in a persistent layout, so it never remounts as the buyer
  // moves around — and plenty of things move the balance without this client
  // knowing: an admin adjustment, a dispute resolved, a second tab, the
  // completion reward landing when support accepts on the brand's behalf.
  // Refetching on navigation keeps the badge honest without a page reload.
  useEffect(() => {
    if (creditsHref) void refetchCredits();
  }, [pathname, creditsHref, refetchCredits]);
  const navLabel = (item: NavItem): string =>
    item.href && item.href === creditsHref && creditsBalance
      ? `${item.label} (${formatCredits(creditsBalance.availablePaise)})`
      : item.label;
  // Admin carries the most destinations of any role (nine, against eight for
  // brand and agency and four for a creator), so the pill that fits the others
  // squeezes its labels.
  const isAdminNav = (pathname || "").split("/")[1] === "admin";

  // Every role's nav now goes horizontal from `lg` (1024px); below that the
  // same links are reached through the hamburger, as they always were.
  // Brand and agency carry eight destinations, which used to wait for `xl`
  // because at the full type scale they need ~740px of track. They fit the
  // 1024-1279px window on a compact scale instead: 11px labels, 14px icons,
  // tighter item padding, a slightly shorter wordmark, a wider pill (96%) and
  // an account button reduced to its avatar. Measured at 1024px that is ~608px
  // of links against ~638px of free track, so nothing overlaps.
  // These have to be whole literal class strings so Tailwind keeps them.
  const wideNav = navItems.length > 5 && !isAdminNav;
  const desktopNavClass = "hidden lg:flex";
  const desktopRowClass = "hidden items-center gap-2 lg:flex";
  const mobileRowClass = "flex items-center gap-1 lg:hidden";
  const mobilePanelClass = "lg:hidden";
  const pillShapeClass = "rounded-[24px] lg:rounded-full";
  // Type scale for one destination. The eight-item navs step down between `lg`
  // and `xl` and pick the roomier sizing back up from `xl`.
  const navItemClass = wideNav
    ? "gap-1 px-1.5 text-[11px] xl:gap-1.5 xl:px-2 xl:text-xs 2xl:px-2.5"
    : "gap-1.5 px-2 text-xs 2xl:px-2.5";
  const navIconClass = wideNav
    ? "size-3.5 shrink-0 xl:size-4"
    : "size-4 shrink-0";
  // The wordmark is the single widest thing on the row, so it gives back the
  // most space; one notch shorter between `lg` and `xl` buys ~24px.
  const logoSizeClass = wideNav ? "lg:h-22 xl:h-26" : "";

  const [hidden, setHidden] = useState(false);
  const { scrollY } = useScroll();

  useMotionValueEvent(scrollY, "change", (latest) => {
    const previous = scrollY.getPrevious() ?? 0;

    if (mobileOpen) return;

    if (latest > 100 && latest > previous) {
      setHidden(true);
    } else {
      setHidden(false);
    }
  });

  return (
    <motion.header
      variants={{
        visible: {
          y: 0,
          transition: { type: "spring", stiffness: 260, damping: 20, mass: 1 },
        },
        hidden: {
          y: "-150%",
          transition: { type: "spring", stiffness: 260, damping: 20, mass: 1 },
        },
      }}
      animate={hidden ? "hidden" : "visible"}
      className={cn(
        "sticky top-4 z-50 mx-auto mb-10 w-[90%]",
        // A nav with eight destinations needs nearly the full line; the
        // marketing nav (two links) keeps the narrow, centred pill.
        isAdminNav
          ? "xl:w-[92%] 2xl:w-[88%]"
          : wideNav
            ? "lg:w-[96%] xl:w-[94%] 2xl:w-[88%]"
            : "xl:w-[75%]",
        className,
      )}
    >
      <div
        className={cn(
          "flex flex-col overflow-visible border border-border/50 bg-[#f7f7f7cc] shadow-sm backdrop-blur-md backdrop-saturate-125 transition-all duration-300 dark:bg-background/60",
          mobileOpen ? "rounded-2xl" : pillShapeClass,
        )}
      >
        {/* Three columns in normal flow. The links used to be an
            `absolute left-1/2 -translate-x-1/2` layer, which took no space:
            on anything narrower than ~1600px they were painted straight over
            the logo on one side and the notifications bell and account menu
            on the other. In flow they push instead of overlap, and the outer
            columns share the spare space evenly (`flex-1`) so the links still
            sit centred whenever there is room to spare. */}
        <div className="relative flex h-12 w-full items-center gap-2 overflow-visible px-4 sm:px-6">
          <div className="flex flex-1 items-center gap-6 overflow-visible lg:gap-8">
            <Link
              href="/"
              prefetch={false}
              className="z-10 flex shrink-0 items-center overflow-visible py-1"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- static public asset; explicit box avoids Next/Image layout collapse in pill navbar */}
              <img
                src="/brand-logo.png"
                alt={`${SITE_NAME} home`}
                width={688}
                height={160}
                className={cn(
                  "h-17.25 max-h-none w-auto max-w-[min(428px,calc(100vw-144px))] object-contain object-left sm:h-21.25 sm:max-w-[min(490px,calc(100vw-208px))] md:h-26 md:max-w-[min(548px,calc(100vw-300px))]",
                  logoSizeClass,
                )}
                loading="eager"
                decoding="async"
                draggable={false}
              />
            </Link>
          </div>

          {navItems.length > 0 && !isAdminNav ? (
            <div className="z-20 flex shrink-0 items-center">
              {/* Tighter between `xl` and `2xl`, where the row has the least
                  room to spare: at `2xl` the pill is wide enough for the
                  roomier spacing. */}
              <nav
                className={cn(
                  desktopNavClass,
                  "items-center gap-0.5 2xl:gap-1",
                )}
              >
                {navItems.map((item) => {
                  const isActive = isNavItemActive(pathname || "", item);

                  if (item.children) {
                    return (
                      <div key={item.label} className="group relative">
                        <button
                          className={cn(
                            "relative flex items-center whitespace-nowrap py-1.5 font-medium transition-colors rounded-full font-heading",
                            navItemClass,
                            isActive
                              ? "text-primary bg-primary/10"
                              : "text-muted-foreground hover:bg-accent hover:text-foreground",
                          )}
                        >
                          <item.icon className={navIconClass} />
                          <span>{item.label}</span>
                          <ChevronDown className="size-3 opacity-50 transition-transform group-hover:rotate-180" />
                        </button>

                        <div className="absolute top-full left-1/2 -translate-x-1/2 pt-4 pointer-events-none opacity-0 translate-y-2 group-hover:pointer-events-auto group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 z-50">
                          <div className="w-[960px] max-w-[95vw] rounded-[2rem] bg-[#f7f7f7] shadow-[0_4px_20px_rgba(0,0,0,0.05)] dark:bg-slate-950 border border-border/50 overflow-hidden flex p-6 gap-6 items-stretch">
                            <div className="flex-1 flex flex-col justify-start pt-1 pl-2">
                              {/* <div className="text-sm text-muted-foreground mb-4 px-4">By feature</div> */}
                              <div className="grid grid-cols-2 gap-2">
                                {item.children.map((child) => (
                                  <Link
                                    key={child.href}
                                    href={child.href}
                                    className="group/link block p-4 rounded-3xl hover:bg-white dark:hover:bg-white/10 transition-all hover:shadow-sm"
                                  >
                                    <div className="font-semibold text-foreground mb-1 group-hover/link:text-primary transition-colors">
                                      {child.label}
                                    </div>
                                    <div className="text-sm text-muted-foreground leading-relaxed">
                                      {child.description}
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <Link
                      key={item.tourId || item.label}
                      href={item.href || "#"}
                      prefetch
                      data-tour={item.tourId}
                      className={cn(
                        "relative flex items-center whitespace-nowrap py-1.5 font-medium transition-colors rounded-full font-heading",
                        navItemClass,
                        isActive
                          ? "text-primary bg-primary/10"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <item.icon className={navIconClass} />
                      {/* Credits is the one label that carries a number, and a
                          balance has no upper bound — "Credits (₹1,00,00,000)"
                          is half as wide again as the row was measured for. Cap
                          it so a large wallet cannot push the account menu out
                          of the pill; ordinary balances stay well inside it. */}
                      <span
                        className={cn(
                          item.href === creditsHref &&
                            (wideNav
                              ? "max-w-[88px] truncate xl:max-w-[120px]"
                              : "max-w-[120px] truncate"),
                        )}
                      >
                        {navLabel(item)}
                      </span>
                    </Link>
                  );
                })}
              </nav>
            </div>
          ) : !isAuthenticated && !isLoading && mounted ? (
            <div className="z-20 flex shrink-0 items-center">
              <GuestAudienceNav className={desktopNavClass} />
            </div>
          ) : null}
          <div className={cn(desktopRowClass, "flex-1 justify-end")}>
            {!mounted || isLoading ? (
              <div className="h-7 w-20 animate-pulse rounded-lg bg-muted" />
            ) : isAuthenticated ? (
              <>
                {isPendingCreator && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="flex items-center text-amber-500 hover:text-amber-600 transition-colors cursor-help px-2">
                        <Info className="size-5" />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>
                      Your profile is under review
                    </TooltipContent>
                  </Tooltip>
                )}
                {/* Admin's navbar is deliberately just the logo and the
                    profile; everything else moved to the sidebar. Admins read
                    notifications on /admin/notifications. */}
                {!isAdminNav && (
                  <span data-tour="nav-notifications" className="inline-flex">
                    <NotificationDropdown />
                  </span>
                )}
                <span data-tour="nav-profile" className="inline-flex">
                  {/* Between `lg` and `xl` the eight-item navs need the ~128px
                      the display name takes, so the button is its avatar
                      alone; the name returns from `xl`. */}
                  <NavbarProfileMenu compact={wideNav} />
                </span>
              </>
            ) : (
              <GuestLoginMenu />
            )}
          </div>

          <div className={cn(mobileRowClass, "flex-1 justify-end")}>
            {isPendingCreator && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center mr-1 text-amber-500 cursor-help">
                    <Info className="size-5" />
                  </div>
                </TooltipTrigger>
                <TooltipContent>Your profile is under review</TooltipContent>
              </Tooltip>
            )}
            {isAuthenticated && !isAdminNav && <NotificationDropdown />}
            {mounted && !isLoading && !isAuthenticated && <GuestLoginMenu />}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setMobileOpen((v) => !v)}
                  aria-label="Toggle menu"
                  aria-expanded={mobileOpen}
                  aria-controls="mobile-nav"
                >
                  {mobileOpen ? (
                    <X className="size-5" />
                  ) : (
                    <Menu className="size-5" />
                  )}
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                {mobileOpen ? "Close menu" : "Open menu"}
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div
          id="mobile-nav"
          role="navigation"
          aria-label="Mobile navigation"
          className={cn(
            "grid transition-[grid-template-rows] duration-300",
            mobilePanelClass,
            mobileOpen
              ? "grid-rows-[1fr] border-t border-border/60"
              : "grid-rows-[0fr] border-t-0",
          )}
        >
          <div className="overflow-hidden">
            <div className="flex flex-col gap-1 px-4 py-3 max-h-[min(100dvh-5.25rem,28rem)] overflow-y-auto">
              {navItems.length > 0 && (
                <>
                  {navItems.map((item) => {
                    const isActive = isNavItemActive(pathname || "", item);
                    if (item.children) {
                      return (
                        <div key={item.label} className="flex flex-col gap-1">
                          <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">
                            {item.label}
                          </div>
                          {item.children.map((child) => {
                            const isChildActive =
                              pathname === child.href ||
                              pathname.startsWith(`${child.href}/`);
                            return (
                              <Link
                                key={child.href}
                                href={child.href}
                                prefetch
                                onClick={() => setMobileOpen(false)}
                                className={cn(
                                  "flex items-center gap-2 rounded-lg pl-6 pr-3 py-2.5 text-sm font-medium font-heading transition-colors",
                                  isChildActive
                                    ? "bg-primary/10 text-primary"
                                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                                )}
                              >
                                <child.icon className="size-4" />
                                {child.label}
                              </Link>
                            );
                          })}
                        </div>
                      );
                    }
                    return (
                      <Link
                        key={item.tourId || item.label}
                        href={item.href || "#"}
                        prefetch
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                          "flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium font-heading transition-colors",
                          isActive
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:bg-accent hover:text-foreground",
                        )}
                      >
                        <item.icon className="size-4" />
                        {navLabel(item)}
                      </Link>
                    );
                  })}
                  <div className="my-2 h-px bg-border/60" />
                </>
              )}

              {!mounted || isLoading ? (
                <div className="px-3 py-2">
                  <div className="h-7 w-32 animate-pulse rounded-lg bg-muted" />
                </div>
              ) : isAuthenticated ? (
                <div className="px-3 py-2">
                  <NavbarProfileMenu onNavigate={() => setMobileOpen(false)} />
                </div>
              ) : (
                <>
                  {/* Mirrors the desktop audience links, which are lg-only. */}
                  <div className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground/80">
                    Explore
                  </div>
                  <Link
                    href="/creators"
                    prefetch
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2 rounded-lg pl-6 pr-3 py-2.5 text-sm font-medium font-heading text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <User className="size-4 opacity-70" />
                    For Creators
                  </Link>
                  <Link
                    href="/brands"
                    prefetch
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2 rounded-lg pl-6 pr-3 py-2.5 text-sm font-medium font-heading text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Briefcase className="size-4 opacity-70" />
                    For Brands/Agencies
                  </Link>
                  <div className="my-2 h-px bg-border/60" />
                  {/* Unified auth: single login + single registration entry. */}
                  <Link
                    href="/login"
                    prefetch
                    onClick={() => setMobileOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium font-heading text-foreground/80 transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <User className="size-4 opacity-70" />
                    Log in
                  </Link>
                  <div className="flex flex-col gap-1 mt-1 border-t border-border/60 pt-2">
                    <Link
                      href="/register"
                      prefetch
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center justify-center gap-2 rounded-full bg-primary px-3 py-2.5 text-sm font-semibold font-heading text-primary-foreground transition-colors hover:bg-primary/90"
                    >
                      Create an account
                    </Link>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </motion.header>
  );
}
