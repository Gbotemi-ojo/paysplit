import * as React from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Split,
  Wallet,
  X,
} from "lucide-react";
import type { NotificationDto } from "@paysplit/shared";
import { useAuth } from "../../context/AuthContext";
import { apiFetch } from "../../lib/api";
import { cn } from "../../lib/utils";
import { Badge, Button } from "../ui/primitives";

const navItems = [
  { to: "/", label: "Overview", icon: LayoutDashboard, end: true },
  { to: "/rules", label: "Split Rules", icon: SlidersHorizontal, end: false },
  { to: "/wallets", label: "Wallets & Beneficiaries", icon: Wallet, end: false },
  { to: "/history", label: "History & Receipts", icon: History, end: false },
  { to: "/kyc", label: "KYC Verification", icon: ShieldCheck, end: false },
  { to: "/settings", label: "Settings", icon: Settings, end: false },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const notifContainerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setNotifOpen(false);
      }
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (
        notifOpen &&
        notifContainerRef.current &&
        !notifContainerRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handleMouseDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [notifOpen]);

  const notifQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: () =>
      apiFetch<{ notifications: NotificationDto[]; unreadCount: number }>("/api/v1/notifications"),
    enabled: Boolean(user),
    refetchInterval: 20_000,
  });

  const markAllRead = useMutation({
    mutationFn: () => apiFetch("/api/v1/notifications/read-all", { method: "POST" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const unreadCount = notifQuery.data?.unreadCount ?? 0;

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Desktop Sidebar — sticky full viewport height so Sign out never scrolls out of view */}
      <aside className="no-print sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-slate-950 text-slate-200 lg:flex">
        <div className="flex h-16 shrink-0 items-center gap-2.5 border-b border-slate-800 px-6">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 font-bold">
            <Split className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-bold tracking-tight text-white">PaySplit</div>
            <div className="text-[11px] text-slate-400">Automated Salary Routing</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "text-slate-300 hover:bg-slate-900 hover:text-white",
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-4">
          <div className="mb-3 flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600/20 text-sm font-semibold text-emerald-400">
              {user?.firstName?.[0]}
              {user?.lastName?.[0]}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">
                {user?.firstName} {user?.lastName}
              </p>
              <p className="truncate text-xs text-slate-400">{user?.email}</p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-slate-300 hover:bg-slate-800 hover:text-white"
            onClick={async () => {
              await logout();
              navigate("/login");
            }}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur-sm lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Toggle navigation menu"
              onClick={() => setMobileMenuOpen((open) => !open)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 lg:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <span className="font-bold text-slate-900 lg:hidden">PaySplit</span>
          </div>

          <div className="flex items-center gap-3">
            {user?.kycStatus === "VERIFIED" ? (
              <Badge tone="emerald">
                <ShieldCheck className="h-3.5 w-3.5" /> KYC Verified
              </Badge>
            ) : (
              <button
                type="button"
                onClick={() => navigate("/kyc")}
                className="cursor-pointer"
              >
                <Badge tone={user?.kycStatus === "REJECTED" ? "rose" : "amber"}>
                  <ShieldAlert className="h-3.5 w-3.5" /> KYC {user?.kycStatus ?? "UNVERIFIED"}
                </Badge>
              </button>
            )}

            <div className="relative" ref={notifContainerRef}>
              <button
                type="button"
                aria-label="Notifications"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setNotifOpen((o) => !o);
                }}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                ) : null}
              </button>

              {notifOpen ? (
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg z-40">
                  <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Notifications
                    </span>
                    {unreadCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => markAllRead.mutate()}
                        className="text-xs font-medium text-emerald-600 hover:underline cursor-pointer"
                      >
                        Mark all read
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {(notifQuery.data?.notifications ?? []).length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        No notifications yet
                      </p>
                    ) : (
                      notifQuery.data?.notifications.map((n) => (
                        <div
                          key={n.id}
                          className={cn(
                            "rounded-lg p-2.5 text-xs",
                            n.isRead ? "bg-slate-50 text-slate-600" : "bg-emerald-50/70 text-slate-900",
                          )}
                        >
                          <div className="font-semibold">{n.title}</div>
                          <div className="mt-0.5 leading-relaxed">{n.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {mobileMenuOpen ? (
          <>
            <div
              data-testid="mobile-menu-backdrop"
              aria-hidden="true"
              onClick={() => setMobileMenuOpen(false)}
              className="no-print fixed inset-0 top-16 z-30 bg-slate-950/40 backdrop-blur-[1px] lg:hidden"
            />
            <nav
              aria-label="Mobile navigation"
              className="no-print fixed inset-x-0 top-16 z-40 flex max-h-[calc(100vh-4rem)] flex-col border-b border-slate-800 bg-slate-950 px-4 py-3 text-slate-200 shadow-xl lg:hidden"
            >
              <div className="flex-1 space-y-1 overflow-y-auto">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        cn(
                          "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
                          isActive
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "text-slate-300 hover:bg-slate-900 hover:text-white",
                        )
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </div>
              <div className="mt-2 shrink-0 border-t border-slate-800 pt-2">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-slate-300 hover:bg-slate-800 hover:text-white"
                  onClick={async () => {
                    setMobileMenuOpen(false);
                    await logout();
                    navigate("/login");
                  }}
                >
                  <LogOut className="h-4 w-4" />
                  Sign out
                </Button>
              </div>
            </nav>
          </>
        ) : null}

        {/* Unverified Email OTP Banner */}
        {user && !user.emailVerified ? (
          <div
            role="status"
            className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-sky-200 bg-sky-50 px-4 py-2 text-xs text-sky-900 lg:px-8"
          >
            <span>
              <strong>Verify your email:</strong> Enter the 6-digit OTP sent to{" "}
              <strong>{user.email}</strong> to secure transaction alerts and receipts.
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate("/verify-email", { state: { email: user.email } })}
            >
              Enter OTP
            </Button>
          </div>
        ) : null}

        {/* Unverified KYC Gate Banner */}
        {user && user.kycStatus !== "VERIFIED" ? (
          <div
            role="status"
            className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 lg:px-8"
          >
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <strong>Disbursements Locked:</strong> You can configure wallets, beneficiaries, and
                split rules now, but must complete Dojah NIN/BVN + Liveness KYC before executing
                splits or payouts.
              </span>
            </div>
            <Button size="sm" variant="secondary" onClick={() => navigate("/kyc")}>
              Complete KYC
            </Button>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
