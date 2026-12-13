import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Building, CheckCircle2, PiggyBank, Plus, Trash2, Users } from "lucide-react";
import {
  formatNaira,
  nairaToKobo,
  type BankDto,
  type BeneficiaryDto,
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
  Modal,
  Skeleton,
} from "../components/ui/primitives";

export function WalletsBeneficiariesPage() {
  const queryClient = useQueryClient();

  const [walletName, setWalletName] = React.useState("");
  const [walletTarget, setWalletTarget] = React.useState("");
  const [withdrawWallet, setWithdrawWallet] = React.useState<WalletDto | null>(null);
  const [withdrawAmountNaira, setWithdrawAmountNaira] = React.useState("");
  const [benNickname, setBenNickname] = React.useState("");
  const [benBankCode, setBenBankCode] = React.useState("058");
  const [bankSearch, setBankSearch] = React.useState("");
  const [benAccountNumber, setBenAccountNumber] = React.useState("");
  const [resolvedName, setResolvedName] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const walletsQuery = useQuery({
    queryKey: ["wallets"],
    queryFn: () => apiFetch<{ wallets: WalletDto[] }>("/api/v1/wallets"),
  });

  const beneficiariesQuery = useQuery({
    queryKey: ["beneficiaries"],
    queryFn: () => apiFetch<{ beneficiaries: BeneficiaryDto[] }>("/api/v1/beneficiaries"),
  });

  const banksQuery = useQuery({
    queryKey: ["banks"],
    queryFn: () => apiFetch<{ banks: BankDto[] }>("/api/v1/payments/banks"),
  });

  const createWallet = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/wallets", {
        method: "POST",
        body: JSON.stringify({
          name: walletName,
          targetAmountKobo: walletTarget.trim() ? nairaToKobo(walletTarget) : null,
        }),
      }),
    onSuccess: async () => {
      setWalletName("");
      setWalletTarget("");
      setFeedback({ type: "success", text: "Savings wallet created." });
      await queryClient.invalidateQueries({ queryKey: ["wallets"] });
    },
    onError: (err) => {
      setFeedback({ type: "error", text: err instanceof ApiError ? err.message : "Failed to create wallet" });
    },
  });

  const deleteWallet = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/wallets/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["wallets"] });
    },
    onError: (err) => {
      setFeedback({ type: "error", text: err instanceof ApiError ? err.message : "Failed to delete wallet" });
    },
  });

  const withdrawFromSavings = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/wallets/${withdrawWallet!.id}/withdraw`, {
        method: "POST",
        body: JSON.stringify({ amountKobo: nairaToKobo(withdrawAmountNaira) }),
      }),
    onSuccess: async () => {
      const name = withdrawWallet?.name ?? "Savings Wallet";
      setWithdrawWallet(null);
      setWithdrawAmountNaira("");
      setFeedback({
        type: "success",
        text: `Moved funds from ${name} back to Salary Collection Wallet.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["wallets"] }),
        queryClient.invalidateQueries({ queryKey: ["ledger", "statement"] }),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Withdrawal failed",
      });
    },
  });

  const resolveAccount = useMutation({
    mutationFn: () =>
      apiFetch<{ account: { accountName: string } }>("/api/v1/payments/resolve-account", {
        method: "POST",
        body: JSON.stringify({ bankCode: benBankCode, accountNumber: benAccountNumber }),
      }),
    onSuccess: (data) => {
      setResolvedName(data.account.accountName);
    },
    onError: (err) => {
      setResolvedName(null);
      setFeedback({ type: "error", text: err instanceof ApiError ? err.message : "Account lookup failed" });
    },
  });

  const createBeneficiary = useMutation({
    mutationFn: () => {
      const bank = (banksQuery.data?.banks ?? []).find((b) => b.code === benBankCode);
      return apiFetch("/api/v1/beneficiaries", {
        method: "POST",
        body: JSON.stringify({
          nickname: benNickname,
          bankCode: benBankCode,
          bankName: bank?.name ?? "Nigerian Bank",
          accountNumber: benAccountNumber,
          accountName: resolvedName ?? undefined,
        }),
      });
    },
    onSuccess: async () => {
      setBenNickname("");
      setBenAccountNumber("");
      setResolvedName(null);
      setFeedback({ type: "success", text: "Beneficiary verified and saved." });
      await queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
    },
    onError: (err) => {
      setFeedback({ type: "error", text: err instanceof ApiError ? err.message : "Failed to add beneficiary" });
    },
  });

  const deleteBeneficiary = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/beneficiaries/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["beneficiaries"] });
    },
  });

  const wallets = walletsQuery.data?.wallets ?? [];
  const beneficiaries = beneficiariesQuery.data?.beneficiaries ?? [];
  const banks = banksQuery.data?.banks ?? [];
  const filteredBanks = React.useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    const list = q
      ? banks.filter((b) => b.name.toLowerCase().includes(q) || b.code.includes(q))
      : banks;
    // Keep current selection always visible and cap unsearched render for snappy DOM
    const sliced = q ? list.slice(0, 60) : list.slice(0, 40);
    const current = banks.find((b) => b.code === benBankCode);
    if (current && !sliced.some((b) => b.code === current.code)) {
      return [current, ...sliced];
    }
    return sliced;
  }, [banks, bankSearch, benBankCode]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Wallets & Beneficiaries
        </h1>
        <p className="text-sm text-slate-500">
          Create goal-based savings wallets and verify Nigerian bank beneficiaries for your split
          rules.
        </p>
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

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Wallets Section */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Create Savings Wallet</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createWallet.mutate();
                }}
                className="grid gap-3 sm:grid-cols-2"
              >
                <div>
                  <Label htmlFor="wallet-name">Goal Name</Label>
                  <Input
                    id="wallet-name"
                    placeholder="House Rent"
                    value={walletName}
                    onChange={(e) => setWalletName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="wallet-target">Target Amount (₦, optional)</Label>
                  <Input
                    id="wallet-target"
                    placeholder="1200000"
                    value={walletTarget}
                    onChange={(e) => setWalletTarget(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={createWallet.isPending}>
                    <Plus className="h-4 w-4" />
                    {createWallet.isPending ? "Creating..." : "Create Savings Wallet"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Your Wallets</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {walletsQuery.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : (
                wallets.map((w) => {
                  const pct =
                    w.targetAmountKobo && w.targetAmountKobo > 0
                      ? Math.min(100, Math.round((w.balanceKobo / w.targetAmountKobo) * 100))
                      : null;
                  return (
                    <div
                      key={w.id}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <PiggyBank className="h-4 w-4 text-emerald-600" />
                          <span className="font-semibold text-slate-900">{w.name}</span>
                          <Badge tone={w.type === "COLLECTION" ? "blue" : "emerald"}>{w.type}</Badge>
                        </div>
                        <div className="text-lg font-bold tabular-nums text-slate-900">
                          {formatNaira(w.balanceKobo)}
                        </div>
                        {pct !== null && w.targetAmountKobo ? (
                          <div className="w-48">
                            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                              <div
                                className="h-full bg-emerald-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-[11px] text-slate-500">
                              {pct}% of {formatNaira(w.targetAmountKobo)}
                            </span>
                          </div>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {!w.isPrimary && w.balanceKobo > 0 ? (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setWithdrawWallet(w);
                              setWithdrawAmountNaira(String(w.balanceKobo / 100));
                            }}
                          >
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                            Move to Collection
                          </Button>
                        ) : null}
                        {!w.isPrimary && w.balanceKobo === 0 ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete ${w.name}`}
                            onClick={() => deleteWallet.mutate(w.id)}
                          >
                            <Trash2 className="h-4 w-4 text-rose-500" />
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>

        {/* Beneficiaries Section */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Add Nigerian Bank Beneficiary</CardTitle>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createBeneficiary.mutate();
                }}
                className="space-y-3"
              >
                <div>
                  <Label htmlFor="ben-nick">Nickname</Label>
                  <Input
                    id="ben-nick"
                    placeholder="Landlord / Mom"
                    value={benNickname}
                    onChange={(e) => setBenNickname(e.target.value)}
                    required
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="ben-bank">Bank</Label>
                    <Input
                      id="ben-bank-search"
                      placeholder="Filter 374 banks (e.g. GTBank, Kuda, Access)..."
                      value={bankSearch}
                      onChange={(e) => setBankSearch(e.target.value)}
                      className="mb-1.5 h-8 text-xs"
                    />
                    <select
                      id="ben-bank"
                      value={benBankCode}
                      onChange={(e) => {
                        setBenBankCode(e.target.value);
                        setResolvedName(null);
                      }}
                      className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                    >
                      {filteredBanks.map((b) => (
                        <option key={b.code} value={b.code}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="ben-acct">10-Digit Account Number</Label>
                    <Input
                      id="ben-acct"
                      maxLength={10}
                      placeholder="0123456789"
                      value={benAccountNumber}
                      onChange={(e) => {
                        setBenAccountNumber(e.target.value.replace(/\D/g, ""));
                        setResolvedName(null);
                      }}
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={benAccountNumber.length !== 10 || resolveAccount.isPending}
                    onClick={() => resolveAccount.mutate()}
                  >
                    <Building className="h-4 w-4" />
                    {resolveAccount.isPending ? "Resolving..." : "Verify Account"}
                  </Button>
                  {resolvedName ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> {resolvedName}
                    </span>
                  ) : null}
                </div>

                <Button type="submit" disabled={createBeneficiary.isPending}>
                  <Plus className="h-4 w-4" />
                  {createBeneficiary.isPending ? "Saving..." : "Save Beneficiary"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Saved Beneficiaries</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {beneficiariesQuery.isLoading ? (
                <Skeleton className="h-24 w-full" />
              ) : beneficiaries.length === 0 ? (
                <EmptyState
                  icon={<Users className="h-5 w-5" />}
                  title="No beneficiaries yet"
                  description="Add external Nigerian bank accounts to automate recurring family upkeep, rent, or vendor payouts."
                />
              ) : (
                beneficiaries.map((b) => (
                  <div
                    key={b.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 p-4"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{b.nickname}</div>
                      <div className="text-xs text-slate-600">{b.accountName}</div>
                      <div className="mt-0.5 font-mono text-xs text-slate-500">
                        {b.bankName} • {b.accountNumber}
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${b.nickname}`}
                      onClick={() => deleteBeneficiary.mutate(b.id)}
                    >
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Modal
        open={Boolean(withdrawWallet)}
        onClose={() => setWithdrawWallet(null)}
        title={
          withdrawWallet
            ? `Move Funds from ${withdrawWallet.name} to Collection`
            : "Move Funds"
        }
      >
        {withdrawWallet ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              withdrawFromSavings.mutate();
            }}
            className="space-y-4"
          >
            <p className="text-xs text-slate-500">
              Available in {withdrawWallet.name}:{" "}
              <strong className="text-slate-900">{formatNaira(withdrawWallet.balanceKobo)}</strong>
            </p>
            <div>
              <Label htmlFor="withdraw-naira">Amount to Move (₦ Naira)</Label>
              <Input
                id="withdraw-naira"
                type="number"
                step="0.01"
                min="0.01"
                max={withdrawWallet.balanceKobo / 100}
                value={withdrawAmountNaira}
                onChange={(e) => setWithdrawAmountNaira(e.target.value)}
                required
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setWithdrawWallet(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={withdrawFromSavings.isPending}>
                {withdrawFromSavings.isPending ? "Moving..." : "Confirm Transfer"}
              </Button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
