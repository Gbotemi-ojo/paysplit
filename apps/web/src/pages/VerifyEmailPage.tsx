import * as React from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { LogOut, MailCheck, RefreshCw, Split } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "../components/ui/primitives";

interface VerifyLocationState {
  email?: string;
  devOtpPreview?: string;
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, refetchUser, logout } = useAuth();
  const state = (location.state as VerifyLocationState | null) ?? {};

  const [email, setEmail] = React.useState(state.email ?? user?.email ?? "");
  const [otp, setOtp] = React.useState("");
  const [devPreview, setDevPreview] = React.useState<string | null>(state.devOtpPreview ?? null);
  const [cooldown, setCooldown] = React.useState(state.email ? 60 : 0);
  const [submitting, setSubmitting] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  React.useEffect(() => {
    if (!email && user?.email) {
      setEmail(user.email);
    }
  }, [email, user?.email]);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({ email, otp }),
      });
      await refetchUser();
      navigate("/");
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Invalid or expired OTP code",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setFeedback(null);
    setResending(true);
    try {
      const res = await apiFetch<{
        sent: boolean;
        cooldownSeconds: number;
        devOtpPreview?: string;
      }>("/api/v1/auth/resend-otp", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setCooldown(res.cooldownSeconds ?? 60);
      if (res.devOtpPreview) {
        setDevPreview(res.devOtpPreview);
      }
      setFeedback({
        type: "success",
        text: "A fresh 6-digit verification code has been sent to your email.",
      });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Unable to resend OTP right now",
      });
    } finally {
      setResending(false);
    }
  };

  if (user?.emailVerified) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2.5 text-white">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-slate-950">
            <Split className="h-5 w-5" />
          </div>
          <span className="text-2xl font-bold tracking-tight">PaySplit</span>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <MailCheck className="h-5 w-5 text-emerald-600" />
              <CardTitle>Verify your email</CardTitle>
            </div>
            <p className="text-xs text-slate-500">
              Enter the 6-digit OTP code sent to <strong>{email || "your email"}</strong>. It
              expires in 10 minutes.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {devPreview ? (
              <div className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                <span>
                  Local SMTP Preview Code: <strong className="font-mono text-sm">{devPreview}</strong>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setOtp(devPreview)}
                >
                  Use Code
                </Button>
              </div>
            ) : null}

            {feedback ? (
              <div
                role="alert"
                className={`rounded-lg border px-3 py-2 text-xs ${
                  feedback.type === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-rose-200 bg-rose-50 text-rose-700"
                }`}
              >
                {feedback.text}
              </div>
            ) : null}

            <form onSubmit={handleVerify} className="space-y-4">
              {!state.email && !user?.email ? (
                <div>
                  <Label htmlFor="otp-email">Email Address</Label>
                  <Input
                    id="otp-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
              ) : null}

              <div>
                <Label htmlFor="otp-code">6-Digit OTP Code</Label>
                <Input
                  id="otp-code"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="123456"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                  className="text-center font-mono text-xl tracking-[0.4em]"
                  required
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting || otp.length !== 6}>
                {submitting ? "Verifying..." : "Verify Email & Continue"}
              </Button>
            </form>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={cooldown > 0 || resending || !email}
                onClick={handleResend}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {cooldown > 0 ? `Resend OTP in ${cooldown}s` : "Resend OTP"}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-slate-500 hover:text-slate-900"
                onClick={async () => {
                  await logout();
                  navigate("/login");
                }}
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign out
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
