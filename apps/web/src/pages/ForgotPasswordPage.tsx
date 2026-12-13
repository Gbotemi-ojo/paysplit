import * as React from "react";
import { Link } from "react-router-dom";
import { Split } from "lucide-react";
import { apiFetch, ApiError } from "../lib/api";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "../components/ui/primitives";

export function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [devResetToken, setDevResetToken] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string; resetToken?: string }>(
        "/api/v1/auth/forgot-password",
        {
          method: "POST",
          body: JSON.stringify({ email }),
        },
      );
      setMessage(res.message);
      if (res.resetToken) {
        setDevResetToken(res.resetToken);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to process password reset");
    } finally {
      setSubmitting(false);
    }
  };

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
            <CardTitle>Reset your password</CardTitle>
            <p className="text-xs text-slate-500">
              Enter your account email and we&apos;ll send you a password reset link.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {error ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </div>
            ) : null}

            {message ? (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <p>{message}</p>
                {devResetToken ? (
                  <Link
                    to={`/reset-password?token=${encodeURIComponent(devResetToken)}`}
                    className="inline-block font-semibold text-emerald-700 underline"
                  >
                    Open Local Reset Link →
                  </Link>
                ) : null}
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="forgot-email">Email Address</Label>
                <Input
                  id="forgot-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Sending reset link..." : "Send Reset Link"}
              </Button>
            </form>

            <p className="text-center text-xs text-slate-500">
              Remembered your password?{" "}
              <Link to="/login" className="font-semibold text-emerald-600 hover:underline">
                Back to Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
