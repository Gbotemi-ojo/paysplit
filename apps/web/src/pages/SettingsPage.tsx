import * as React from "react";
import { Link } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import { KeyRound, MailCheck, Settings, ShieldCheck, User } from "lucide-react";
import type { PayCycleFrequency } from "@paysplit/shared";
import { useAuth } from "../context/AuthContext";
import { apiFetch, ApiError } from "../lib/api";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "../components/ui/primitives";
import { NigerianPhoneInput } from "../components/ui/NigerianPhoneInput";

export function SettingsPage() {
  const { user, refetchUser } = useAuth();

  const [firstName, setFirstName] = React.useState(user?.firstName ?? "");
  const [lastName, setLastName] = React.useState(user?.lastName ?? "");
  const [phone, setPhone] = React.useState(user?.phone ?? "");

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmNewPassword, setConfirmNewPassword] = React.useState("");

  const [feedback, setFeedback] = React.useState<{ type: "success" | "error"; text: string } | null>(
    null,
  );

  React.useEffect(() => {
    if (user) {
      setFirstName(user.firstName);
      setLastName(user.lastName);
      setPhone(user.phone ?? "");
    }
  }, [user]);

  const updateProfile = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          firstName,
          lastName,
          ...(phone.trim() ? { phone: phone.trim() } : {}),
        }),
      }),
    onSuccess: async () => {
      await refetchUser();
      setFeedback({ type: "success", text: "Profile details updated." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof ApiError ? err.message : "Failed to update profile",
      });
    },
  });

  const updateSchedule = useMutation({
    mutationFn: (payload: { autoSplitEnabled?: boolean; payCycleFrequency?: PayCycleFrequency }) =>
      apiFetch("/api/v1/schedule", { method: "PATCH", body: JSON.stringify(payload) }),
    onSuccess: async () => {
      await refetchUser();
      setFeedback({ type: "success", text: "Pay-cycle automation preferences saved." });
    },
  });

  const changePassword = useMutation({
    mutationFn: () => {
      if (newPassword !== confirmNewPassword) {
        throw new Error("New passwords do not match");
      }
      return apiFetch("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
    },
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      setFeedback({ type: "success", text: "Password updated successfully." });
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to update password",
      });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Account Settings</h1>
        <p className="text-sm text-slate-500">
          Manage your personal profile, salary pay-cycle automation, and account security.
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
        {/* Profile Card */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <User className="h-4 w-4 text-emerald-600" />
              <CardTitle>Profile Details</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateProfile.mutate();
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="set-first">First Name</Label>
                  <Input
                    id="set-first"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="set-last">Last Name</Label>
                  <Input
                    id="set-last"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="set-email">Email</Label>
                <Input id="set-email" value={user?.email ?? ""} disabled />
              </div>
              <div>
                <Label htmlFor="set-phone">Nigerian Phone Number</Label>
                <NigerianPhoneInput id="set-phone" value={phone} onChange={setPhone} />
                <p className="mt-1 text-[11px] text-slate-500">
                  11-digit Nigerian format (e.g. 08012345678 → +234 8012345678)
                </p>
              </div>
              <Button type="submit" disabled={updateProfile.isPending}>
                {updateProfile.isPending ? "Saving..." : "Save Profile"}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Verification & Schedule Card */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-emerald-600" />
                <CardTitle>Verification & Automation Status</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3">
                <div className="flex items-center gap-2">
                  <MailCheck className="h-4 w-4 text-slate-600" />
                  <span className="font-medium text-slate-800">Email OTP Verification</span>
                </div>
                {user?.emailVerified ? (
                  <Badge tone="emerald">Verified</Badge>
                ) : (
                  <Link to="/verify-email">
                    <Badge tone="amber">Verify Now →</Badge>
                  </Link>
                )}
              </div>

              <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-slate-600" />
                  <span className="font-medium text-slate-800">Dojah NIN/BVN KYC</span>
                </div>
                <Link to="/kyc">
                  <Badge tone={user?.kycStatus === "VERIFIED" ? "emerald" : "amber"}>
                    {user?.kycStatus ?? "UNVERIFIED"}
                  </Badge>
                </Link>
              </div>

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <Label htmlFor="set-cycle">Scheduled Pay Cycle</Label>
                <select
                  id="set-cycle"
                  value={user?.payCycleFrequency ?? "NONE"}
                  onChange={(e) =>
                    updateSchedule.mutate({
                      payCycleFrequency: e.target.value as PayCycleFrequency,
                    })
                  }
                  className="flex h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
                >
                  <option value="NONE">Manual Only</option>
                  <option value="DAILY">Daily</option>
                  <option value="WEEKLY">Weekly</option>
                  <option value="BIWEEKLY">Bi-Weekly</option>
                  <option value="MONTHLY">Monthly</option>
                </select>
                <label className="mt-2 inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(user?.autoSplitEnabled)}
                    onChange={(e) => updateSchedule.mutate({ autoSplitEnabled: e.target.checked })}
                  />
                  Automatically split salary as soon as pay-in lands
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-emerald-600" />
                <CardTitle>Change Password</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  changePassword.mutate();
                }}
                className="space-y-3"
              >
                <div>
                  <Label htmlFor="cur-pw">Current Password</Label>
                  <Input
                    id="cur-pw"
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="new-pw">New Password</Label>
                  <Input
                    id="new-pw"
                    type="password"
                    placeholder="Min 8 chars, 1 uppercase, 1 number"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="confirm-new-pw">Confirm New Password</Label>
                  <Input
                    id="confirm-new-pw"
                    type="password"
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    required
                  />
                </div>
                <Button type="submit" variant="secondary" disabled={changePassword.isPending}>
                  {changePassword.isPending ? "Updating..." : "Update Password"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
