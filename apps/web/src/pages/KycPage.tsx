import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ShieldAlert, ShieldCheck, Upload } from "lucide-react";
import type { KycStatus } from "@paysplit/shared";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Skeleton,
} from "../components/ui/primitives";

const SANDBOX_TEST_SELFIE =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof";

interface KycHistoryItem {
  id: string;
  provider: string;
  verificationType: string;
  ninMasked: string | null;
  bvnMasked: string | null;
  livenessPassed: boolean | null;
  livenessScore: number | null;
  selfieMatchConfidence: number | null;
  status: KycStatus;
  verifiedName: string | null;
  rejectionReason: string | null;
  createdAt: string;
}

export function KycPage() {
  const { refetchUser } = useAuth();
  const queryClient = useQueryClient();

  const [nin, setNin] = React.useState("");
  const [bvn, setBvn] = React.useState("");
  const [selfieImage, setSelfieImage] = React.useState("");
  const [mode, setMode] = React.useState<"full" | "nin-lookup" | "bvn-lookup">("nin-lookup");
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  const statusQuery = useQuery({
    queryKey: ["kyc", "status"],
    queryFn: () =>
      apiFetch<{ kycStatus: KycStatus; verifications: KycHistoryItem[] }>("/api/v1/kyc/status"),
  });

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (mode === "nin-lookup") {
        return apiFetch("/api/v1/kyc/verify-nin", {
          method: "POST",
          body: JSON.stringify({ nin }),
        });
      }
      if (mode === "bvn-lookup") {
        return apiFetch("/api/v1/kyc/verify-bvn", {
          method: "POST",
          body: JSON.stringify({ bvn }),
        });
      }
      return apiFetch("/api/v1/kyc/submit", {
        method: "POST",
        body: JSON.stringify({
          nin: nin || undefined,
          bvn: bvn || undefined,
          selfieImage: selfieImage || SANDBOX_TEST_SELFIE,
        }),
      });
    },
    onSuccess: async () => {
      setFeedback({
        type: "success",
        text: "Dojah KYC verification completed! Disbursements and automated splits are now unlocked.",
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["kyc", "status"] }),
        refetchUser(),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "KYC verification failed",
      });
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setSelfieImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const kycStatus = statusQuery.data?.kycStatus ?? "UNVERIFIED";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Identity & KYC Verification
          </h1>
          <p className="text-sm text-slate-500">
            Powered by Dojah Sandbox. Raw NIN/BVN numbers are AES-256-GCM encrypted and masked at
            rest.
          </p>
        </div>
        <Badge
          tone={
            kycStatus === "VERIFIED"
              ? "emerald"
              : kycStatus === "REJECTED"
                ? "rose"
                : "amber"
          }
          className="px-3 py-1 text-sm"
        >
          {kycStatus === "VERIFIED" ? (
            <ShieldCheck className="h-4 w-4" />
          ) : (
            <ShieldAlert className="h-4 w-4" />
          )}
          Status: {kycStatus}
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
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Verify Identity via Dojah</CardTitle>
            <p className="text-xs text-slate-500">
              Sandbox test values: NIN <code className="font-mono font-semibold">70123456789</code>{" "}
              • BVN <code className="font-mono font-semibold">22222222222</code>
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={mode === "nin-lookup" ? "secondary" : "outline"}
                onClick={() => setMode("nin-lookup")}
              >
                NIN Lookup
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === "bvn-lookup" ? "secondary" : "outline"}
                onClick={() => setMode("bvn-lookup")}
              >
                BVN Lookup
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === "full" ? "secondary" : "outline"}
                onClick={() => setMode("full")}
              >
                Full NIN/BVN + Selfie Liveness
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setNin("70123456789");
                  setBvn("22222222222");
                  setSelfieImage(SANDBOX_TEST_SELFIE);
                }}
              >
                Fill Dojah Sandbox Test Data
              </Button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitMutation.mutate();
              }}
              className="space-y-4"
            >
              {mode !== "bvn-lookup" ? (
                <div>
                  <Label htmlFor="kyc-nin">11-Digit NIN</Label>
                  <Input
                    id="kyc-nin"
                    maxLength={11}
                    placeholder="70123456789"
                    value={nin}
                    onChange={(e) => setNin(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
              ) : null}

              {mode !== "nin-lookup" ? (
                <div>
                  <Label htmlFor="kyc-bvn">11-Digit BVN</Label>
                  <Input
                    id="kyc-bvn"
                    maxLength={11}
                    placeholder="22222222222"
                    value={bvn}
                    onChange={(e) => setBvn(e.target.value.replace(/\D/g, ""))}
                  />
                </div>
              ) : null}

              {mode === "full" ? (
                <div>
                  <Label htmlFor="kyc-selfie">Live Selfie Image (Base64)</Label>
                  <div className="flex flex-wrap items-center gap-3">
                    <label
                      htmlFor="kyc-selfie"
                      className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <Upload className="h-4 w-4" />
                      Upload Selfie Photo
                    </label>
                    <input
                      id="kyc-selfie"
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setSelfieImage(SANDBOX_TEST_SELFIE)}
                    >
                      Use Sandbox Selfie
                    </Button>
                    {selfieImage ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-600 font-medium">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Selfie attached
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <Button type="submit" disabled={submitMutation.isPending}>
                {submitMutation.isPending ? "Verifying with Dojah..." : "Submit KYC Verification"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Verification Audit Log</CardTitle>
          </CardHeader>
          <CardContent>
            {statusQuery.isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : (statusQuery.data?.verifications ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                No verification attempts recorded yet.
              </p>
            ) : (
              <div className="space-y-3">
                {statusQuery.data?.verifications.map((v) => (
                  <div key={v.id} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900">{v.verificationType}</span>
                      <Badge tone={v.status === "VERIFIED" ? "emerald" : "rose"}>{v.status}</Badge>
                    </div>
                    {v.verifiedName ? (
                      <p className="mt-1 text-slate-700">Holder: {v.verifiedName}</p>
                    ) : null}
                    {v.ninMasked ? <p className="text-slate-500 font-mono">NIN: {v.ninMasked}</p> : null}
                    {v.bvnMasked ? <p className="text-slate-500 font-mono">BVN: {v.bvnMasked}</p> : null}
                    {v.rejectionReason ? (
                      <p className="mt-1 text-rose-600">{v.rejectionReason}</p>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
