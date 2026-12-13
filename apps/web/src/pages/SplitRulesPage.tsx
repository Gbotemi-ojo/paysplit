import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Calculator,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import {
  bpsToPercent,
  calculateSplitAllocation,
  formatNaira,
  MoneyMathError,
  nairaToKobo,
  percentToBps,
  type AllocationType,
  type BeneficiaryDto,
  type DestinationType,
  type SplitRuleDto,
  type WalletDto,
} from "@paysplit/shared";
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
  Skeleton,
} from "../components/ui/primitives";

export function SplitRulesPage() {
  const queryClient = useQueryClient();

  const [name, setName] = React.useState("");
  const [allocationType, setAllocationType] = React.useState<AllocationType>("PERCENTAGE");
  const [amountInput, setAmountInput] = React.useState("20");
  const [destinationType, setDestinationType] = React.useState<DestinationType>("WALLET");
  const [destinationWalletId, setDestinationWalletId] = React.useState("");
  const [destinationBeneficiaryId, setDestinationBeneficiaryId] = React.useState("");
  const [sampleSalaryNaira, setSampleSalaryNaira] = React.useState("500000");
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const rulesQuery = useQuery({
    queryKey: ["split-rules"],
    queryFn: () =>
      apiFetch<{
        rules: SplitRuleDto[];
        summary: { totalPercentageBps: number; totalFixedKobo: number };
      }>("/api/v1/split-rules"),
  });

  const walletsQuery = useQuery({
    queryKey: ["wallets"],
    queryFn: () => apiFetch<{ wallets: WalletDto[] }>("/api/v1/wallets"),
  });

  const beneficiariesQuery = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => apiFetch<{ beneficiaries: BeneficiaryDto[] }>("/api/v1/beneficiaries"),
  });

  const savingsWallets = (walletsQuery.data?.wallets ?? []).filter((w) => w.type === "SAVINGS");
  const beneficiaries = beneficiariesQuery.data?.beneficiaries ?? [];
  const rules = rulesQuery.data?.rules ?? [];

  React.useEffect(() => {
    if (!destinationWalletId && savingsWallets[0]) {
      setDestinationWalletId(savingsWallets[0].id);
    }
  }, [destinationWalletId, savingsWallets]);

  React.useEffect(() => {
    if (!destinationBeneficiaryId && beneficiaries[0]) {
      setDestinationBeneficiaryId(beneficiaries[0].id);
    }
  }, [destinationBeneficiaryId, beneficiaries]);

  const createRule = useMutation({
    mutationFn: () => {
      const payload = {
        name,
        allocationType,
        fixedAmountKobo: allocationType === "FIXED" ? nairaToKobo(amountInput) : null,
        percentageBps: allocationType === "PERCENTAGE" ? percentToBps(Number(amountInput)) : null,
        destinationType,
        destinationWalletId: destinationType === "WALLET" ? destinationWalletId : null,
        destinationBeneficiaryId:
          destinationType === "BENEFICIARY" ? destinationBeneficiaryId : null,
        isActive: true,
      };
      return apiFetch("/api/v1/split-rules", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async () => {
      setName("");
      setFeedback({ type: "success", text: "Split rule added." });
      await queryClient.invalidateQueries({ queryKey: ["split-rules"] });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError || err instanceof MoneyMathError ? err.message : "Failed to save rule",
      });
    },
  });

  const toggleRule = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      apiFetch(`/api/v1/split-rules/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["split-rules"] });
    },
  });

  const deleteRule = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/split-rules/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["split-rules"] });
    },
  });

  const reorderRules = useMutation({
    mutationFn: (orderedIds: string[]) =>
      apiFetch("/api/v1/split-rules/reorder", {
        method: "PUT",
        body: JSON.stringify({ orderedIds }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["split-rules"] });
    },
  });

  const moveRule = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= rules.length) return;
    const ids = rules.map((r) => r.id);
    const [item] = ids.splice(index, 1);
    if (!item) return;
    ids.splice(target, 0, item);
    reorderRules.mutate(ids);
  };

  // Live deterministic kobo preview powered by @paysplit/shared
  const previewState = React.useMemo(() => {
    try {
      const salaryKobo = nairaToKobo(sampleSalaryNaira || "0");
      if (salaryKobo <= 0) {
        return { error: "Enter a positive sample salary", result: null };
      }
      const result = calculateSplitAllocation(salaryKobo, rules);
      return { error: null, result };
    } catch (err) {
      return {
        error: err instanceof Error ? err.message : "Invalid allocation setup",
        result: null,
      };
    }
  }, [rules, sampleSalaryNaira]);

  const totalPct = bpsToPercent(rulesQuery.data?.summary.totalPercentageBps ?? 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Split-Rule Builder</h1>
          <p className="text-sm text-slate-500">
            Combine fixed amounts and percentages in priority order. Any leftover kobo stays safely
            in your primary collection wallet.
          </p>
        </div>
        <Badge tone={totalPct > 100 ? "rose" : "emerald"} className="px-3 py-1 text-sm">
          Active Percentage Allocated: {totalPct.toFixed(2)}% / 100%
        </Badge>
      </div>

      {feedback ? (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Rule Creation & Priority List */}
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>Add Split Rule</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createRule.mutate();
                }}
                className="grid gap-4 sm:grid-cols-2"
              >
                <div className="sm:col-span-2">
                  <Label htmlFor="rule-name">Rule Name</Label>
                  <Input
                    id="rule-name"
                    placeholder="e.g., Emergency Savings 20% or House Rent"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="rule-alloc-type">Allocation Type</Label>
                  <select
                    id="rule-alloc-type"
                    value={allocationType}
                    onChange={(e) => {
                      const next = e.target.value as AllocationType;
                      setAllocationType(next);
                      setAmountInput(next === "PERCENTAGE" ? "15" : "50000");
                    }}
                    className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FIXED">Fixed Amount (₦)</option>
                  </select>
                </div>

                <div>
                  <Label htmlFor="rule-value">
                    {allocationType === "PERCENTAGE" ? "Percentage (%)" : "Fixed Amount (₦)"}
                  </Label>
                  <Input
                    id="rule-value"
                    type="number"
                    step={allocationType === "PERCENTAGE" ? "0.01" : "1"}
                    min="0.01"
                    max={allocationType === "PERCENTAGE" ? "100" : undefined}
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value)}
                    required
                  />
                </div>

                <div>
                  <Label htmlFor="rule-dest-type">Destination Type</Label>
                  <select
                    id="rule-dest-type"
                    value={destinationType}
                    onChange={(e) => setDestinationType(e.target.value as DestinationType)}
                    className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                  >
                    <option value="WALLET">Savings Wallet</option>
                    <option value="BENEFICIARY">External Bank Beneficiary</option>
                  </select>
                </div>

                <div>
                  <Label htmlFor="rule-dest-id">Destination</Label>
                  {destinationType === "WALLET" ? (
                    <select
                      id="rule-dest-id"
                      value={destinationWalletId}
                      onChange={(e) => setDestinationWalletId(e.target.value)}
                      className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    >
                      {savingsWallets.length === 0 ? (
                        <option value="">Create a savings wallet first</option>
                      ) : (
                        savingsWallets.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                          </option>
                        ))
                      )}
                    </select>
                  ) : (
                    <select
                      id="rule-dest-id"
                      value={destinationBeneficiaryId}
                      onChange={(e) => setDestinationBeneficiaryId(e.target.value)}
                      className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    >
                      {beneficiaries.length === 0 ? (
                        <option value="">Add a beneficiary first</option>
                      ) : (
                        beneficiaries.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.nickname} ({b.bankName})
                          </option>
                        ))
                      )}
                    </select>
                  )}
                </div>

                <div className="sm:col-span-2">
                  <Button type="submit" disabled={createRule.isPending}>
                    <Plus className="h-4 w-4" />
                    {createRule.isPending ? "Saving Rule..." : "Add Split Rule"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Ordered Split Rules ({rules.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {rulesQuery.isLoading ? (
                <Skeleton className="h-28 w-full" />
              ) : rules.length === 0 ? (
                <EmptyState
                  icon={<SlidersHorizontal className="h-5 w-5" />}
                  title="No split rules configured"
                  description="Add rules above to automatically distribute your salary into savings goals and beneficiaries."
                />
              ) : (
                rules.map((rule, idx) => (
                  <div
                    key={rule.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 text-xs font-bold text-white">
                        {idx + 1}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-900">{rule.name}</span>
                          <Badge tone={rule.allocationType === "FIXED" ? "blue" : "emerald"}>
                            {rule.allocationType === "FIXED"
                              ? formatNaira(rule.fixedAmountKobo ?? 0)
                              : `${bpsToPercent(rule.percentageBps ?? 0)}%`}
                          </Badge>
                          {!rule.isActive ? <Badge tone="slate">Paused</Badge> : null}
                        </div>
                        <div className="text-xs text-slate-500">
                          Destination: {rule.destinationLabel ?? rule.destinationType}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Move ${rule.name} up`}
                        disabled={idx === 0}
                        onClick={() => moveRule(idx, -1)}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Move ${rule.name} down`}
                        disabled={idx === rules.length - 1}
                        onClick={() => moveRule(idx, 1)}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => toggleRule.mutate({ id: rule.id, isActive: !rule.isActive })}
                      >
                        {rule.isActive ? "Pause" : "Resume"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Delete ${rule.name}`}
                        onClick={() => deleteRule.mutate(rule.id)}
                      >
                        <Trash2 className="h-4 w-4 text-rose-500" />
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Live Breakdown Preview Calculator */}
        <Card className="h-fit sticky top-20">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Calculator className="h-5 w-5 text-emerald-600" />
              <CardTitle>Live Breakdown Preview</CardTitle>
            </div>
            <p className="text-xs text-slate-500">
              Exact kobo simulation using PaySplit&apos;s integer allocation engine.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <Label htmlFor="sample-salary">Sample Salary (₦ Naira)</Label>
              <Input
                id="sample-salary"
                value={sampleSalaryNaira}
                onChange={(e) => setSampleSalaryNaira(e.target.value)}
                placeholder="500000"
              />
            </div>

            {previewState.error ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700"
              >
                {previewState.error}
              </div>
            ) : previewState.result ? (
              <div className="space-y-3">
                <div className="space-y-2 border-b border-slate-100 pb-3">
                  {previewState.result.allocations.length === 0 ? (
                    <p className="text-xs text-slate-500">No active rules to allocate.</p>
                  ) : (
                    previewState.result.allocations.map((item) => (
                      <div key={item.ruleId} className="flex items-center justify-between text-xs">
                        <span className="text-slate-700 font-medium">{item.ruleName}</span>
                        <span className="font-semibold tabular-nums text-slate-900">
                          {formatNaira(item.amountKobo)}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Total Allocated</span>
                    <span className="font-semibold tabular-nums text-emerald-700">
                      {formatNaira(previewState.result.totalAllocatedKobo)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Retained Remainder</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {formatNaira(previewState.result.remainderKobo)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-2 text-sm font-bold">
                    <span>Salary Input</span>
                    <span className="tabular-nums">
                      {formatNaira(previewState.result.incomingAmountKobo)}
                    </span>
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
