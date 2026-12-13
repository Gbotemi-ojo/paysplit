import * as React from "react";
import { Link, useNavigate } from "react-router-dom";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Split } from "lucide-react";
import { signupSchema } from "@paysplit/shared";
import { z } from "zod";
import { apiFetch, ApiError } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import { Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "../components/ui/primitives";
import { NigerianPhoneInput } from "../components/ui/NigerianPhoneInput";

const signupFormSchema = signupSchema
  .extend({
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type SignupForm = z.infer<typeof signupFormSchema>;

export function SignupPage() {
  const navigate = useNavigate();
  const { refetchUser } = useAuth();
  const [serverError, setServerError] = React.useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignupForm>({
    resolver: zodResolver(signupFormSchema),
    defaultValues: {
      phone: "",
    },
  });

  const onSubmit = async (values: SignupForm) => {
    setServerError(null);
    const { confirmPassword: _confirmPassword, ...payload } = values;
    try {
      const res = await apiFetch<{ user: { email: string }; devOtpPreview?: string }>(
        "/api/v1/auth/signup",
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      );
      await refetchUser();
      navigate("/verify-email", {
        state: { email: res.user.email, devOtpPreview: res.devOtpPreview },
      });
    } catch (err) {
      setServerError(err instanceof ApiError ? err.message : "Unable to create account");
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
            <CardTitle>Create your PaySplit account</CardTitle>
            <p className="text-xs text-slate-500">
              Get a dedicated collection wallet and automate every naira of your salary.
            </p>
          </CardHeader>
          <CardContent>
            {serverError ? (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {serverError}
              </div>
            ) : null}

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="signup-first">First Name</Label>
                  <Input id="signup-first" placeholder="Ada" {...register("firstName")} />
                  {errors.firstName ? (
                    <p className="mt-1 text-xs text-rose-600">{errors.firstName.message}</p>
                  ) : null}
                </div>
                <div>
                  <Label htmlFor="signup-last">Last Name</Label>
                  <Input id="signup-last" placeholder="Okafor" {...register("lastName")} />
                  {errors.lastName ? (
                    <p className="mt-1 text-xs text-rose-600">{errors.lastName.message}</p>
                  ) : null}
                </div>
              </div>

              <div>
                <Label htmlFor="signup-email">Work or Personal Email</Label>
                <Input
                  id="signup-email"
                  type="email"
                  placeholder="ada@paysplit.ng"
                  {...register("email")}
                />
                {errors.email ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
                ) : null}
              </div>

              <div>
                <Label htmlFor="signup-phone">Nigerian Phone Number</Label>
                <Controller
                  name="phone"
                  control={control}
                  render={({ field }) => (
                    <NigerianPhoneInput
                      id="signup-phone"
                      value={field.value ?? ""}
                      onChange={field.onChange}
                      onBlur={field.onBlur}
                    />
                  )}
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Enter your 11-digit Nigerian number (e.g. 08012345678 → +234 8012345678)
                </p>
                {errors.phone ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.phone.message}</p>
                ) : null}
              </div>

              <div>
                <Label htmlFor="signup-password">Password</Label>
                <Input
                  id="signup-password"
                  type="password"
                  placeholder="Min 8 chars, 1 uppercase, 1 number"
                  {...register("password")}
                />
                {errors.password ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.password.message}</p>
                ) : null}
              </div>

              <div>
                <Label htmlFor="signup-confirm-password">Confirm Password</Label>
                <Input
                  id="signup-confirm-password"
                  type="password"
                  placeholder="Re-enter your password"
                  {...register("confirmPassword")}
                />
                {errors.confirmPassword ? (
                  <p className="mt-1 text-xs text-rose-600">{errors.confirmPassword.message}</p>
                ) : null}
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? "Creating account..." : "Create account"}
              </Button>
            </form>

            <p className="mt-5 text-center text-xs text-slate-500">
              Already have an account?{" "}
              <Link to="/login" className="font-semibold text-emerald-600 hover:underline">
                Sign in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
