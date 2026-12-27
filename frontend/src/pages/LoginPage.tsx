import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { z } from "zod";

import { ApiError } from "@/api/client";
import { InformationBanner } from "@/components/InformationBanner";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { useAuth } from "@/hooks/useAuth";
import { useInformationBanner } from "@/hooks/useInformationBanner";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const { t } = useTranslation(["auth"]);
  const [formError, setFormError] = useState<string | null>(null);
  const banner = useInformationBanner()?.login ?? null;

  // Built inside the component (not at module scope) so the validation messages can
  // go through t(), which isn't available at module scope.
  const loginSchema = useMemo(
    () =>
      z.object({
        email: z.string().min(1, t("Email is required")),
        password: z.string().min(1, t("Password is required")),
      }),
    [t],
  );
  type LoginFormValues = z.infer<typeof loginSchema>;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({ resolver: zodResolver(loginSchema) });

  async function onSubmit(values: LoginFormValues) {
    setFormError(null);
    try {
      await login(values.email, values.password);
      navigate("/", { replace: true });
    } catch (err) {
      // Generic message: don't reveal whether the email exists.
      setFormError(
        err instanceof ApiError ? err.message : t("Something went wrong. Please try again."),
      );
    }
  }

  return (
    <main className="bg-background flex min-h-screen flex-col items-center justify-center gap-4 p-4">
      {banner && <InformationBanner {...banner} className="max-w-sm" />}
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>{t("Sign in to Ifrit")}</h1>
          </CardTitle>
          <CardDescription>{t("Enter your email and password to continue.")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <FieldGroup>
              <Field data-invalid={!!errors.email}>
                <FieldLabel htmlFor="email">{t("Email")}</FieldLabel>
                {/* Not type="email": the browser would rewrite a Unicode domain into its
                    ASCII form before sending it, which then matches no account. The text
                    field needs telling not to capitalize or correct an address. */}
                <Input
                  id="email"
                  type="text"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  aria-invalid={!!errors.email}
                  {...register("email")}
                />
                <FieldError errors={errors.email && [errors.email]} />
              </Field>
              <Field data-invalid={!!errors.password}>
                <FieldLabel htmlFor="password">{t("Password")}</FieldLabel>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  aria-invalid={!!errors.password}
                  {...register("password")}
                />
                <FieldError errors={errors.password && [errors.password]} />
              </Field>
              {formError && <p className="text-destructive text-sm">{formError}</p>}
              <Button type="submit" disabled={isSubmitting} className="mt-2">
                {isSubmitting && <Spinner />}
                {isSubmitting ? t("Signing in…") : t("Sign in")}
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
