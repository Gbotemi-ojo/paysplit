import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FileText,
  History,
  Printer,
  RefreshCw,
} from "lucide-react";
import {
  formatNaira,
  koboToNairaString,
  type LedgerEntryDto,
  type SplitRunDto,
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
  Modal,
  Skeleton,
} from "../components/ui/primitives";

function triggerBrowserDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function HistoryReceiptsPage() {
  const queryClient = useQueryClient();
  const [selectedRun, setSelectedRun] = React.useState<SplitRunDto | null>(null);
  const [tab, setTab] = React.useState<"runs" | "ledger">("runs");
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const runsQuery = useQuery({
    queryKey: ["split-runs"],
    queryFn: () => apiFetch<{ runs: SplitRunDto[] }>("/api/v1/split-runs"),
  });

  const ledgerQuery = useQuery({
    queryKey: ["ledger", "statement"],
    queryFn: () => apiFetch<{ entries: LedgerEntryDto[] }>("/api/v1/ledger/statement"),
  });

  const retryRun = useMutation({
    mutationFn: (runId: string) =>
      apiFetch<{ retriedCount: number; run: SplitRunDto }>(`/api/v1/split-runs/${runId}/retry`, {
        method: "POST",
      }),
    onSuccess: async (data) => {
      setSelectedRun(data.run);
      setFeedback({
        type: "success",
        text: `Retried ${data.retriedCount} failed leg(s). Updated run status: ${data.run.status}.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["split-runs"] }),
        queryClient.invalidateQueries({ queryKey: ["wallets"] }),
        queryClient.invalidateQueries({ queryKey: ["ledger", "statement"] }),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Failed to retry legs",
      });
    },
  });

  const handleDownloadReceipt = (run: SplitRunDto) => {
    const legsRows = (run.legs ?? [])
      .map(
        (leg) =>
          `<tr><td>${leg.destinationLabel}</td><td>${leg.destinationType}</td><td>${formatNaira(leg.amountKobo)}</td><td>${leg.status}</td><td>${leg.providerReference ?? "-"}</td></tr>`,
      )
      .join("");

    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>PaySplit Receipt ${run.id.slice(0, 8).toUpperCase()}</title>
<style>body{font-family:Inter,Arial,sans-serif;padding:32px;color:#0f172a}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #e2e8f0;padding:8px;text-align:left;font-size:13px}th{background:#f8fafc}</style></head>
<body>
<h1>PaySplit Transaction Receipt</h1>
<p><strong>Receipt #:</strong> PS-${run.id.slice(0, 8).toUpperCase()}</p>
<p><strong>Date:</strong> ${new Date(run.createdAt).toLocaleString()}</p>
<p><strong>Trigger:</strong> ${run.triggerType} | <strong>Status:</strong> ${run.status}</p>
<p><strong>Total Input:</strong> ${formatNaira(run.totalInputKobo)} | <strong>Allocated:</strong> ${formatNaira(run.totalAllocatedKobo)} | <strong>Remainder:</strong> ${formatNaira(run.remainderKobo)}</p>
<table><thead><tr><th>Destination</th><th>Type</th><th>Amount</th><th>Status</th><th>Reference</th></tr></thead><tbody>${legsRows}</tbody></table>
</body></html>`;

    triggerBrowserDownload(
      `paysplit-receipt-${run.id.slice(0, 8)}.html`,
      html,
      "text/html;charset=utf-8",
    );
  };

  const handleExportCsvStatement = () => {
    const entries = ledgerQuery.data?.entries ?? [];
    const header = "Date,EntryType,Category,AmountNGN,BalanceBeforeNGN,BalanceAfterNGN,Reference,Description\n";
    const body = entries
      .map((e) =>
        [
          e.createdAt,
          e.entryType,
          e.category,
          koboToNairaString(e.amountKobo),
          koboToNairaString(e.balanceBeforeKobo),
          koboToNairaString(e.balanceAfterKobo),
          `"${e.reference}"`,
          `"${e.description.replaceAll('"', '""')}"`,
        ].join(","),
      )
      .join("\n");
    triggerBrowserDownload("paysplit-account-statement.csv", header + body, "text/csv;charset=utf-8");
  };

  const runs = runsQuery.data?.runs ?? [];
  const entries = ledgerQuery.data?.entries ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            History, Receipts & Statements
          </h1>
          <p className="text-sm text-slate-500">
            Inspect every split leg, retry failed beneficiary transfers, and download audit
            receipts or CSV statements.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={tab === "runs" ? "secondary" : "outline"}
            onClick={() => setTab("runs")}
          >
            Split Executions
          </Button>
          <Button
            size="sm"
            variant={tab === "ledger" ? "secondary" : "outline"}
            onClick={() => setTab("ledger")}
          >
            Double-Entry Ledger
          </Button>
          <Button size="sm" variant="outline" onClick={handleExportCsvStatement}>
            <Download className="h-4 w-4" />
            Export CSV Statement
          </Button>
        </div>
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

      {tab === "runs" ? (
        <Card>
          <CardHeader>
            <CardTitle>Split Execution History</CardTitle>
          </CardHeader>
          <CardContent>
            {runsQuery.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : runs.length === 0 ? (
              <EmptyState
                icon={<History className="h-5 w-5" />}
                title="No split runs yet"
                description="Once you execute a manual, pay-in, or scheduled salary split, your receipts will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2.5 pr-4">Receipt #</th>
                      <th className="py-2.5 pr-4">Date</th>
                      <th className="py-2.5 pr-4">Input</th>
                      <th className="py-2.5 pr-4">Allocated</th>
                      <th className="py-2.5 pr-4">Remainder</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {runs.map((run) => (
                      <tr key={run.id} className="hover:bg-slate-50">
                        <td className="py-3 pr-4 font-mono text-xs font-semibold text-slate-900">
                          PS-{run.id.slice(0, 8).toUpperCase()}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600">
                          {new Date(run.createdAt).toLocaleString()}
                        </td>
                        <td className="py-3 pr-4 font-semibold tabular-nums">
                          {formatNaira(run.totalInputKobo)}
                        </td>
                        <td className="py-3 pr-4 tabular-nums text-emerald-700 font-medium">
                          {formatNaira(run.totalAllocatedKobo)}
                        </td>
                        <td className="py-3 pr-4 tabular-nums text-slate-600">
                          {formatNaira(run.remainderKobo)}
                        </td>
                        <td className="py-3 pr-4">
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
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelectedRun(run)}
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Receipt
                            </Button>
                            {run.status === "PARTIAL_FAILURE" || run.status === "FAILED" ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={retryRun.isPending}
                                onClick={() => retryRun.mutate(run.id)}
                              >
                                <RefreshCw className="h-3.5 w-3.5" />
                                Retry Failed
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Immutable Double-Entry Ledger</CardTitle>
          </CardHeader>
          <CardContent>
            {ledgerQuery.isLoading ? (
              <Skeleton className="h-36 w-full" />
            ) : entries.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">No ledger entries recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Date</th>
                      <th className="py-2 pr-3">Type</th>
                      <th className="py-2 pr-3">Category</th>
                      <th className="py-2 pr-3">Amount</th>
                      <th className="py-2 pr-3">Before</th>
                      <th className="py-2 pr-3">After</th>
                      <th className="py-2">Description</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2.5 pr-3 text-slate-500">
                          {new Date(entry.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone={entry.entryType === "CREDIT" ? "emerald" : "rose"}>
                            {entry.entryType}
                          </Badge>
                        </td>
                        <td className="py-2.5 pr-3 font-medium">{entry.category}</td>
                        <td className="py-2.5 pr-3 font-semibold tabular-nums">
                          {formatNaira(entry.amountKobo)}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums text-slate-500">
                          {formatNaira(entry.balanceBeforeKobo)}
                        </td>
                        <td className="py-2.5 pr-3 tabular-nums text-slate-900 font-medium">
                          {formatNaira(entry.balanceAfterKobo)}
                        </td>
                        <td className="py-2.5 text-slate-600">{entry.description}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Transaction Detail & Printable Receipt Modal */}
      <Modal
        open={Boolean(selectedRun)}
        onClose={() => setSelectedRun(null)}
        title={
          selectedRun
            ? `Split Receipt • PS-${selectedRun.id.slice(0, 8).toUpperCase()}`
            : "Split Receipt"
        }
      >
        {selectedRun ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
              <div>
                <div className="text-slate-500">Input</div>
                <div className="mt-0.5 font-bold tabular-nums text-slate-900">
                  {formatNaira(selectedRun.totalInputKobo)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Allocated</div>
                <div className="mt-0.5 font-bold tabular-nums text-emerald-700">
                  {formatNaira(selectedRun.totalAllocatedKobo)}
                </div>
              </div>
              <div>
                <div className="text-slate-500">Remainder</div>
                <div className="mt-0.5 font-bold tabular-nums text-slate-900">
                  {formatNaira(selectedRun.remainderKobo)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase text-slate-500">Allocation Legs</div>
              {(selectedRun.legs ?? []).map((leg) => (
                <div
                  key={leg.id}
                  className="flex items-center justify-between rounded-lg border border-slate-100 p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{leg.destinationLabel}</div>
                    <div className="text-slate-500">
                      {leg.destinationType} • Ref: {leg.providerReference ?? "pending"}
                    </div>
                    {leg.failureReason ? (
                      <div className="mt-0.5 text-rose-600">{leg.failureReason}</div>
                    ) : null}
                  </div>
                  <div className="text-right">
                    <div className="font-bold tabular-nums text-slate-900">
                      {formatNaira(leg.amountKobo)}
                    </div>
                    <Badge
                      tone={
                        leg.status === "SUCCEEDED"
                          ? "emerald"
                          : leg.status === "FAILED"
                            ? "rose"
                            : "amber"
                      }
                    >
                      {leg.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>

            <div className="no-print flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              <Button variant="outline" size="sm" onClick={() => window.print()}>
                <Printer className="h-4 w-4" />
                Print Receipt
              </Button>
              <Button size="sm" onClick={() => handleDownloadReceipt(selectedRun)}>
                <Download className="h-4 w-4" />
                Download Receipt
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
