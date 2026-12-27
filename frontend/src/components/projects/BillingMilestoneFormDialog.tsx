import { zodResolver } from "@hookform/resolvers/zod";
import { useMemo, useState, useId } from "react";
import { useForm, useWatch } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";

import { ApiError } from "@/api/client";
import { addBillingMilestone, updateBillingMilestone } from "@/api/projects";
import { DueDatePicker } from "@/components/projects/DueDatePicker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import {
  BLANK_MILESTONE_FORM,
  fitsCurrency,
  isDecimalInput,
  type MilestoneFormValues,
  percentFromValueInput,
  valueFromPercentInput,
} from "@/lib/billingMilestones";
import { stripGrouping } from "@/lib/format";
import { milestoneDecimals } from "@/lib/milestoneMath";

interface BillingMilestoneFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  /** Present when editing an existing milestone in place; absent for add/duplicate. */
  milestoneId?: string;
  initialValues?: MilestoneFormValues;
  /** The project's contract value (sum of its service lines), the base of the %. */
  contractValue: string;
  minorUnit: number | null | undefined;
  onSaved: () => void;
}

export function BillingMilestoneFormDialog({
  open,
  onOpenChange,
  projectId,
  milestoneId,
  initialValues,
  contractValue,
  minorUnit,
  onSaved,
}: BillingMilestoneFormDialogProps) {
  const { t } = useTranslation(["projects", "common"]);
  const fieldId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  // With no contract value there is nothing to take a percentage of: only the value can be
  // entered.
  const hasContractValue = Number(contractValue) !== 0;

  const schema = useMemo(
    () =>
      z.object({
        description: z.string().refine((v) => v.trim().length > 0, {
          message: t("Description is required"),
        }),
        dueDate: z.string().nullable(),
        percent: z.string(),
        value: z
          .string()
          .refine(isDecimalInput, { message: t("Value must be a number of zero or more") })
          .refine((v) => !isDecimalInput(v) || fitsCurrency(v, minorUnit), {
            message: t("Value can have at most {{count}} decimals", {
              count: milestoneDecimals(minorUnit),
            }),
          }),
      }),
    [t, minorUnit],
  );

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<MilestoneFormValues>({
    resolver: zodResolver(schema),
    defaultValues: initialValues ?? BLANK_MILESTONE_FORM,
  });

  // The parent mounts this dialog afresh each time it is used, with `open` already true, so the
  // form and the state above start from the props and nothing needs resetting on open. A parent
  // that kept one mounted across uses would have to give it a `key` instead.

  const dueDate = useWatch({ control, name: "dueDate" });
  const percent = useWatch({ control, name: "percent" });
  const value = useWatch({ control, name: "value" });

  // Whichever of % and Value was typed in last is in charge; the other follows it. Only
  // the value is ever saved.
  function handlePercentChange(input: string) {
    setValue("percent", input);
    setValue("value", valueFromPercentInput(input, contractValue, minorUnit));
  }

  function handleValueChange(input: string) {
    setValue("value", input);
    setValue("percent", percentFromValueInput(input, contractValue));
  }

  async function onSubmit(values: MilestoneFormValues) {
    setFormError(null);
    const payload = {
      description: values.description.trim(),
      due_date: values.dueDate,
      value: stripGrouping(values.value).trim(),
    };
    try {
      if (milestoneId) {
        await updateBillingMilestone(projectId, milestoneId, payload);
      } else {
        await addBillingMilestone(projectId, payload);
      }
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : t("Failed to save billing milestone."),
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {milestoneId ? t("Edit billing milestone") : t("Add billing milestone")}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${fieldId}-milestone-description`}>{t("Description")}</Label>
            <Input
              id={`${fieldId}-milestone-description`}
              aria-invalid={!!errors.description}
              {...register("description")}
            />
            {errors.description && (
              <p className="text-destructive text-sm">{errors.description.message}</p>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor={`${fieldId}-milestone-due-date`}>{t("Due date")}</Label>
            <DueDatePicker
              id={`${fieldId}-milestone-due-date`}
              value={dueDate}
              onChange={(next) => setValue("dueDate", next)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${fieldId}-milestone-percent`}>%</Label>
              <Input
                id={`${fieldId}-milestone-percent`}
                inputMode="decimal"
                disabled={!hasContractValue}
                value={percent}
                onChange={(e) => handlePercentChange(e.target.value)}
              />
              {!hasContractValue && (
                <p className="text-muted-foreground text-sm">
                  {t("Add service lines to enter a percentage.")}
                </p>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${fieldId}-milestone-value`}>{t("Value")}</Label>
              <Input
                id={`${fieldId}-milestone-value`}
                inputMode="decimal"
                aria-invalid={!!errors.value}
                value={value}
                onChange={(e) => handleValueChange(e.target.value)}
              />
              {errors.value && (
                <p className="text-destructive text-sm">{errors.value.message}</p>
              )}
            </div>
          </div>

          {formError && <p className="text-destructive text-sm">{formError}</p>}

          <DialogFooter>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Spinner />}
              {isSubmitting ? t("Saving…", { ns: "common" }) : t("Save", { ns: "common" })}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
