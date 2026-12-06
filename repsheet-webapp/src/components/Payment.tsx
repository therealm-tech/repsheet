import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ErrorText } from "@/components/ui";
import { api, keys } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/errors";
import type { Coaching, Workout } from "@/lib/api/schemas";

export function PaymentTag({ paid }: { paid: boolean }) {
	const { t } = useTranslation();
	return (
		<span className={paid ? "tag tag-ok" : "tag tag-orange"}>
			{paid ? t("payment.paid") : t("payment.unpaid")}
		</span>
	);
}

/** Keeps every list that counts unpaid workouts in step with a payment just recorded. */
export function useUpdatePayment() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: ({ workoutId, paid }: { workoutId: string; paid: boolean }) =>
			api.updateWorkoutPayment(workoutId, paid),
		onSuccess: (coaching, { workoutId }) => {
			queryClient.setQueryData<Workout>(keys.workout(workoutId), (workout) =>
				workout ? { ...workout, coaching } : workout,
			);
			for (const queryKey of [
				keys.coachedWorkouts,
				keys.athletes,
				keys.workouts,
			]) {
				void queryClient.invalidateQueries({ queryKey });
			}
		},
	});
}

/** The coach's switch on a workout they coached. */
export function PaymentSwitch({
	workoutId,
	coaching,
	athleteName,
}: {
	workoutId: string;
	coaching: Coaching;
	athleteName: string;
}) {
	const { t } = useTranslation();
	const update = useUpdatePayment();
	const paid = coaching.paid;
	return (
		<div className="stack-tight">
			<label className={paid ? "switch-row on" : "switch-row"}>
				<span className="grow">
					<span className="strong line-block">{t("payment.toggle")}</span>
					<span className="muted small line-block">
						{paid
							? t("payment.paidHint", { name: athleteName })
							: t("payment.unpaidHint")}
					</span>
				</span>
				<input
					type="checkbox"
					role="switch"
					aria-checked={paid}
					className="sr-only"
					checked={paid}
					disabled={update.isPending}
					onChange={(e) => update.mutate({ workoutId, paid: e.target.checked })}
				/>
				<span className="switch" aria-hidden="true" />
			</label>
			{update.isError ? (
				<ErrorText>
					{errorMessage(update.error, { fallback: "saveFailed" })}
				</ErrorText>
			) : null}
		</div>
	);
}
