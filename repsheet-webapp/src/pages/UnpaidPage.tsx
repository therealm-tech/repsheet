import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { DateIcon } from "@/components/DateIcon";
import { useUpdatePayment } from "@/components/Payment";
import { Empty, ErrorText } from "@/components/ui";
import { api, keys } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/errors";
import type { CoachedWorkout } from "@/lib/api/schemas";
import { formatDay, formatMinutes } from "@/lib/dates";
import { useAthletes } from "@/lib/hooks";

/** The sessions the caller coached and was not paid for yet, across their athletes. */
export function UnpaidPage({ athleteId }: { athleteId?: string | undefined }) {
	const { t } = useTranslation();
	const [filter, setFilter] = useState(athleteId ?? null);
	const [last, setLast] = useState<CoachedWorkout | null>(null);
	const athletes = useAthletes().data?.items ?? [];
	const unpaid = useQuery({
		queryKey: [...keys.coachedWorkouts, "unpaid"],
		queryFn: () => api.coachedWorkouts({ paid: false, perPage: 100 }),
	});
	const pay = useUpdatePayment();

	const items = unpaid.data?.items ?? [];
	const nameOf = (id: string) => athletes.find((a) => a.id === id)?.name ?? "";
	const owing = athletes.filter((a) =>
		items.some((workout) => workout.athleteId === a.id),
	);
	const shown = items.filter((w) => filter === null || w.athleteId === filter);
	const chips = [
		{ id: null, label: t("payment.all", { count: items.length }) },
		...owing.map((a) => ({
			id: a.id,
			label: `${a.name} · ${items.filter((w) => w.athleteId === a.id).length}`,
		})),
	];

	return (
		<main className="screen narrow">
			<header className="bar">
				<Link
					to="/athletes"
					className="icon-button"
					aria-label={t("athlete.backToAthletes")}
				>
					‹
				</Link>
				<h1 className="display page-title center grow">{t("payment.title")}</h1>
				<span className="icon-spacer" />
			</header>

			{owing.length > 1 ? (
				<fieldset className="chips field-group">
					<legend className="sr-only">{t("payment.filter")}</legend>
					{chips.map((chip) => (
						<button
							key={chip.id ?? "all"}
							type="button"
							className={filter === chip.id ? "chip on" : "chip"}
							aria-pressed={filter === chip.id}
							onClick={() => setFilter(chip.id)}
						>
							{chip.label}
						</button>
					))}
				</fieldset>
			) : null}

			{unpaid.isError ? <ErrorText>{t("payment.loadFailed")}</ErrorText> : null}
			{unpaid.isSuccess && shown.length === 0 ? (
				<Empty>{t("payment.empty")}</Empty>
			) : null}
			{shown.length > 0 ? (
				<ul className="card list">
					{shown.map((workout) => {
						const name = nameOf(workout.athleteId);
						return (
							<li key={workout.id} className="list-item">
								<Link
									to="/athletes/$athleteId/workouts/$workoutId"
									params={{
										athleteId: workout.athleteId,
										workoutId: workout.id,
									}}
									className="row grow"
								>
									<DateIcon day={workout.performedOn} />
									<span className="grow">
										<span className="strong">{workout.name}</span>
										<span className="muted small line-block">
											{[
												name,
												formatDay(workout.performedOn),
												t("common.blocks", { count: workout.blockCount }),
												workout.durationMinutes === null
													? null
													: formatMinutes(workout.durationMinutes),
											]
												.filter(Boolean)
												.join(" · ")}
										</span>
									</span>
								</Link>
								<button
									type="button"
									className="btn btn-small"
									aria-label={t("payment.markPaidNamed", {
										name: workout.name,
										day: formatDay(workout.performedOn),
									})}
									disabled={pay.isPending}
									onClick={() =>
										pay.mutate(
											{ workoutId: workout.id, paid: true },
											{ onSuccess: () => setLast(workout) },
										)
									}
								>
									{t("payment.markPaid")}
								</button>
							</li>
						);
					})}
				</ul>
			) : null}

			{pay.isError ? (
				<ErrorText>
					{errorMessage(pay.error, { fallback: "saveFailed" })}
				</ErrorText>
			) : null}
			{last ? (
				<div className="undo-bar" role="status">
					<span className="grow">
						{t("payment.markedPaid", {
							name: last.name,
							day: formatDay(last.performedOn),
						})}
					</span>
					<button
						type="button"
						className="btn btn-small accent"
						disabled={pay.isPending}
						onClick={() =>
							pay.mutate(
								{ workoutId: last.id, paid: false },
								{ onSuccess: () => setLast(null) },
							)
						}
					>
						{t("payment.undo")}
					</button>
				</div>
			) : null}
		</main>
	);
}
