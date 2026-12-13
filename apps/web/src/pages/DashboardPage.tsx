import * as React from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  Check,
  Copy,
  PiggyBank,
  Play,
  PlusCircle,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatNaira,
  nairaToKobo,
  type PayCycleFrequency,
  type SplitRunDto,
  type WalletDto,
} from "@paysplit/shared";
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Label,
  Modal,
  Skeleton,
} from "../components/ui/primitives";

export function DashboardPage() {
  const { user, refetchUser } = useAuth();
  const queryClient = useQueryClient();

  const [copied, setCopied] = React.useState(false);
  const [payInModalOpen, setPayInModalOpen] = React.useState(false);
  const [payInAmountNaira, setPayInAmountNaira] = React.useState("500000");
  const [payInSender, setPayInSender] = React.useState("Acme Payroll Ltd");
  const [payInAutoSplit, setPayInAutoSplit] = React.useState(false);
  const [actionBanner, setActionBanner] = React.useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const walletsQuery = useQuery({
    queryKey: ["wallets"],
    queryFn: () => apiFetch<{ wallets: WalletDto[] }>("/api/v1/wallets"),
  });

  const runsQuery = useQuery({
    queryKey: ["split-runs"],
    queryFn: () => apiFetch<{ runs: SplitRunDto[] }>("/api/v1/split-runs"),
  });

  const provisionVa = useMutation({
    mutationFn: () => apiFetch("/api/v1/payments/virtual-account", { method: "POST" }),
    onSuccess: async () => {
      await refetchUser();
      setActionBanner({ type: "success", text: "Dedicated HePaid collection account provisioned." });
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        text: err instanceof ApiError ? err.message : "Failed to provision virtual account",
      });
    },
  });

  const simulatePayIn = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/payments/sandbox/simulate-payin", {
        method: "POST",
        body: JSON.stringify({
          amountKobo: nairaToKobo(payInAmountNaira),
          senderName: payInSender,
          triggerAutoSplit: payInAutoSplit,
        }),
      }),
    onSuccess: async () => {
      setPayInModalOpen(false);
      setActionBanner({
        type: "success",
        text: `Simulated salary pay-in of ${formatNaira(nairaToKobo(payInAmountNaira))} credited!`,
      });
      await Promise.all([
        refetchUser(),
        queryClient.invalidateQueries({ queryKey: ["wallets"] }),
        queryClient.invalidateQueries({ queryKey: ["split-runs"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        text: err instanceof ApiError ? err.message : "Failed to simulate pay-in",
      });
    },
  });

  const runSplitNow = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/split-runs/execute", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: async () => {
      setActionBanner({
        type: "success",
        text: "Salary split executed successfully! Check History & Receipts for the breakdown.",
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["wallets"] }),
        queryClient.invalidateQueries({ queryKey: ["split-runs"] }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
    onError: (err) => {
      setActionBanner({
        type: "error",
        text: err instanceof ApiError ? err.message : "Split execution failed",
      });
    },
  });

  const updateSchedule = useMutation({
    mutationFn: (payload: { autoSplitEnabled?: boolean; payCycleFrequency?: PayCycleFrequency }) =>
      apiFetch("/api/v1/schedule", { method: "PATCH", body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await refetchUser();
      setActionBanner({ type: "success", text: "Pay-cycle automation preferences updated." });
    },
  });

  const walletsList = walletsQuery.data?.wallets ?? [];
  const collectionWallet = walletsList.find((w) => w.type === "COLLECTION");
  const savingsWallets = walletsList.filter((w) => w.type === "SAVINGS");
  const totalSavedKobo = savingsWallets.reduce((sum, w) => sum + w.balanceKobo, 0);

  const runs = runsQuery.data?.runs ?? [];
  const totalSplitVolumeKobo = runs.reduce((sum, r) => sum + r.totalAllocatedKobo, 0);

  const chartData = runs
    .slice(0, 6)
    .reverse()
    .map((r, idx) => ({
      name: `Run #${idx + 1}`,
      allocatedNaira: Math.round(r.totalAllocatedKobo / 100),
      remainderNaira: Math.round(r.remainderKobo / 100),
    }));

  const handleCopyAccount = async () => {
    if (!user?.virtualAccountNumber) return;
    await navigator.clipboard?.writeText(user.virtualAccountNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Welcome back, {user?.firstName}
          </h1>
          <p className="text-sm text-slate-500">
            Track your collection wallet, savings goals, and automated salary splits.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button variant="outline" onClick={() => setPayInModalOpen(true)}>
            <PlusCircle className="h-4 w-4" />
            Simulate Salary Pay-In
          </Button>
          <Button
            onClick={() => runSplitNow.mutate()}
            disabled={runSplitNow.isPending}
          >
            <Play className="h-4 w-4" />
            {runSplitNow.isPending ? "Running Split..." : "Run Split Now"}
          </Button>
        </div>
      </div>

      {actionBanner ? (
        <div
          role="alert"
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            actionBanner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{actionBanner.text}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="ml-4 text-xs font-semibold hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* KPI Overview Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Collection Balance</span>
              <Wallet className="h-4 w-4 text-emerald-600" />
            </div>
            {walletsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-36" />
            ) : (
              <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNaira(collectionWallet?.balanceKobo ?? 0)}
              </div>
            )}
            <p className="mt-1 text-xs text-slate-400">Ready for automated or manual split</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Saved</span>
              <PiggyBank className="h-4 w-4 text-sky-600" />
            </div>
            {walletsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-36" />
            ) : (
              <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNaira(totalSavedKobo)}
              </div>
            )}
            <p className="mt-1 text-xs text-slate-400">
              Across {savingsWallets.length} savings goal wallet{savingsWallets.length === 1 ? "" : "s"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Split Volume</span>
              <TrendingUp className="h-4 w-4 text-indigo-600" />
            </div>
            {runsQuery.isLoading ? (
              <Skeleton className="mt-3 h-8 w-36" />
            ) : (
              <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
                {formatNaira(totalSplitVolumeKobo)}
              </div>
            )}
            <p className="mt-1 text-xs text-slate-400">{runs.length} total executions</p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Pay-Cycle Schedule</span>
              <CalendarClock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 flex items-center gap-2">
              <select
                aria-label="Pay cycle frequency"
                value={user?.payCycleFrequency ?? "NONE"}
                onChange={(e) =>
                  updateSchedule.mutate({
                    payCycleFrequency: e.target.value as PayCycleFrequency,
                  })
                }
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900"
              >
                <option value="NONE">Manual Only</option>
                <option value="DAILY">Daily</option>
                <option value="WEEKLY">Weekly</option>
                <option value="BIWEEKLY">Bi-Weekly</option>
                <option value="MONTHLY">Monthly</option>
              </select>
            </div>
            <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(user?.autoSplitEnabled)}
                onChange={(e) => updateSchedule.mutate({ autoSplitEnabled: e.target.checked })}
                className="rounded border-slate-300 text-emerald-600"
              />
              Auto-split immediately on pay-in
            </label>
          </CardContent>
        </Card>
      </div>

      {/* Virtual Collection Account + Analytics Chart */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="bg-slate-950 text-white border-slate-800">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-white">Dedicated Collection Account</CardTitle>
              <Building2 className="h-5 w-5 text-emerald-400" />
            </div>
            <p className="text-xs text-slate-400">
              Share this account number with your employer for automatic salary routing.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {user?.virtualAccountNumber ? (
              <>
                <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-4">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    {user.virtualAccountBank}
                  </div>
                  <div className="mt-1 flex items-center justify-between">
                    <span className="font-mono text-2xl font-bold tracking-wider text-emerald-400">
                      {user.virtualAccountNumber}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-slate-300 hover:bg-slate-800 hover:text-white"
                      onClick={handleCopyAccount}
                    >
                      {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                    </Button>
                  </div>
                  <div className="mt-2 text-xs text-slate-300">{user.virtualAccountName}</div>
                </div>
                <Button
                  className="w-full"
                  onClick={() => setPayInModalOpen(true)}
                >
                  Simulate Salary Pay-In
                </Button>
              </>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-300">
                  Generate your dedicated Nigerian virtual account via HePaid Sandbox in one click.
                </p>
                <Button
                  className="w-full"
                  onClick={() => provisionVa.mutate()}
                  disabled={provisionVa.isPending}
                >
                  {provisionVa.isPending ? "Provisioning..." : "Provision Virtual Account"}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Split Volume Analytics (₦)</CardTitle>
              <p className="text-xs text-slate-500">Allocated vs retained remainder across recent runs</p>
            </div>
            <Link
              to="/history"
              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:underline"
            >
              View all <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <EmptyState
                icon={<TrendingUp className="h-5 w-5" />}
                title="No split executions yet"
                description="Simulate a salary pay-in, configure your split rules, and run your first split to see live analytics."
                action={
                  <Link to="/rules">
                    <Button size="sm">Configure Split Rules</Button>
                  </Link>
                }
              />
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="name" fontSize={12} />
                    <YAxis fontSize={12} />
                    <Tooltip />
                    <Bar dataKey="allocatedNaira" name="Allocated (₦)" fill="#059669" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="remainderNaira" name="Retained (₦)" fill="#94a3b8" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Runs */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <CardTitle>Recent Split Executions</CardTitle>
          <Link to="/history" className="text-xs font-semibold text-emerald-600 hover:underline">
            Full history & receipts
          </Link>
        </CardHeader>
        <CardContent>
          {runsQuery.isLoading ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : runs.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No splits have run yet. Click <strong>Run Split Now</strong> once your KYC is verified and rules are active.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="py-2.5 pr-4">Date</th>
                    <th className="py-2.5 pr-4">Trigger</th>
                    <th className="py-2.5 pr-4">Input</th>
                    <th className="py-2.5 pr-4">Allocated</th>
                    <th className="py-2.5 pr-4">Remainder</th>
                    <th className="py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {runs.slice(0, 5).map((run) => (
                    <tr key={run.id} className="hover:bg-slate-50">
                      <td className="py-3 pr-4 text-xs text-slate-600">
                        {new Date(run.createdAt).toLocaleString()}
                      </td>
                      <td className="py-3 pr-4 text-xs font-medium">{run.triggerType}</td>
                      <td className="py-3 pr-4 font-semibold tabular-nums">
                        {formatNaira(run.totalInputKobo)}
                      </td>
                      <td className="py-3 pr-4 tabular-nums text-emerald-700 font-medium">
                        {formatNaira(run.totalAllocatedKobo)}
                      </td>
                      <td className="py-3 pr-4 tabular-nums text-slate-600">
                        {formatNaira(run.remainderKobo)}
                      </td>
                      <td className="py-3">
                        <Badge
                          tone={
                            run.status === "COMPLETED"
                              ? "emerald"
                              : run.status === "PARTIAL_FAILURE"
                                ? "amber"
                                : "rose"
                          }
                        >
                          {run.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Sandbox Pay-In Simulator Modal */}
      <Modal
        open={payInModalOpen}
        onClose={() => setPayInModalOpen(false)}
        title="Simulate Salary Pay-In (Sandbox)"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            simulatePayIn.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <Label htmlFor="sim-amount">Salary Amount (₦ Naira)</Label>
            <Input
              id="sim-amount"
              type="text"
              value={payInAmountNaira}
              onChange={(e) => setPayInAmountNaira(e.target.value)}
              placeholder="500000"
            />
          </div>
          <div>
            <Label htmlFor="sim-sender">Employer / Sender Name</Label>
            <Input
              id="sim-sender"
              value={payInSender}
              onChange={(e) => setPayInSender(e.target.value)}
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={payInAutoSplit}
              onChange={(e) => setPayInAutoSplit(e.target.checked)}
            />
            Trigger Auto-Split immediately (requires Verified KYC & active rules)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayInModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={simulatePayIn.isPending}>
              {simulatePayIn.isPending ? "Crediting..." : "Credit Salary"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
