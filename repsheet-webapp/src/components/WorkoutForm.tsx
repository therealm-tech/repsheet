import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ErrorText, Segmented } from "@/components/ui";
import { validationMessage } from "@/lib/api/errors";
import type { LinkedAccount } from "@/lib/api/schemas";

const WorkoutFormSchema = z.object({
	name: z.string().trim().min(1, "workoutNameRequired").max(100, "nameTooLong"),
	performedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateRequired"),
	durationMinutes: z
		.string()
		.trim()
		.transform((text, ctx) => {
			if (text === "") {
				return null;
			}
			const value = Number(text);
			if (!Number.isInteger(value) || value < 1 || value > 1440) {
				ctx.addIssue({
					code: "custom",
					message: "durationRange",
				});
				return z.NEVER;
			}
			return value;
		}),
	note: z
		.string()
		.trim()
		.transform((text) => text || null),
});
export type WorkoutFormValues = z.output<typeof WorkoutFormSchema> & {
	/** Null for a session done alone, or when the form offers no coach. */
	coachId: string | null;
};

export interface WorkoutFormInitial {
	name: string;
	performedOn: string;
	durationMinutes: number | null;
	note: string | null;
	coachId?: string | null;
}

/** A workout's details; a planned session's, `withDuration` off, since it has not happened yet. */
export function WorkoutForm({
	title,
	initial,
	withNote,
	withDuration = true,
	defaultName,
	notePlaceholder,
	coaches = [],
	submitLabel,
	pending,
	error,
	onSubmit,
	onCancel,
}: {
	title: string;
	initial: WorkoutFormInitial;
	withNote: boolean;
	withDuration?: boolean;
	/** Derives the name from the date, until the user types a name of their own. */
	defaultName?: ((day: string) => string) | undefined;
	notePlaceholder?: string;
	/** The athlete's coaches, one of whom may have coached the session. */
	coaches?: LinkedAccount[];
	submitLabel: string;
	pending: boolean;
	error: string | null;
	onSubmit: (values: WorkoutFormValues) => void;
	onCancel: () => void;
}) {
	const { t } = useTranslation();
	const id = useId();
	const [name, setName] = useState(initial.name);
	const [nameEdited, setNameEdited] = useState(false);
	const [performedOn, setPerformedOn] = useState(initial.performedOn);
	const [duration, setDuration] = useState(
		initial.durationMinutes === null ? "" : String(initial.durationMinutes),
	);
	const [note, setNote] = useState(initial.note ?? "");
	const [coachId, setCoachId] = useState(initial.coachId ?? null);
	const coach = coaches.find((c) => c.id === coachId);
	const [invalid, setInvalid] = useState<string | null>(null);

	function submit(event: FormEvent) {
		event.preventDefault();
		const parsed = WorkoutFormSchema.safeParse({
			name,
			performedOn,
			durationMinutes: duration,
			note,
		});
		if (!parsed.success) {
			setInvalid(validationMessage(parsed.error));
			return;
		}
		setInvalid(null);
		onSubmit({ ...parsed.data, coachId: coach?.id ?? null });
	}

	const message = invalid ?? error;
	return (
		<form className="stack" onSubmit={submit} aria-label={title} noValidate>
			<div>
				<label className="label" htmlFor={`${id}-name`}>
					{t("workoutForm.name")}
				</label>
				<input
					id={`${id}-name`}
					className="input"
					value={name}
					onChange={(e) => {
						setName(e.target.value);
						setNameEdited(true);
					}}
				/>
			</div>
			<div className="row form-pair">
				<div className="grow">
					<label className="label" htmlFor={`${id}-date`}>
						{t("workoutForm.date")}
					</label>
					<input
						id={`${id}-date`}
						className="input"
						type="date"
						value={performedOn}
						onChange={(e) => {
							setPerformedOn(e.target.value);
							if (defaultName && !nameEdited && e.target.value) {
								setName(defaultName(e.target.value));
							}
						}}
					/>
				</div>
				{withDuration ? (
					<div className="grow">
						<label className="label" htmlFor={`${id}-duration`}>
							{t("workoutForm.duration")}
						</label>
						<input
							id={`${id}-duration`}
							className="input"
							inputMode="numeric"
							placeholder="55"
							value={duration}
							onChange={(e) => setDuration(e.target.value)}
						/>
					</div>
				) : null}
			</div>
			{withNote ? (
				<div>
					<label className="label" htmlFor={`${id}-note`}>
						{t("workoutForm.note")}
					</label>
					<textarea
						id={`${id}-note`}
						className="input textarea"
						placeholder={notePlaceholder ?? t("workoutForm.notePlaceholder")}
						value={note}
						onChange={(e) => setNote(e.target.value)}
					/>
				</div>
			) : null}
			{coaches.length > 0 ? (
				<div>
					<span className="label" aria-hidden="true">
						{t("workoutForm.coach")}
					</span>
					<Segmented
						label={t("workoutForm.coach")}
						options={[
							{ value: "", label: t("workoutForm.noCoach") },
							...coaches.map((c) => ({ value: c.id, label: c.name })),
						]}
						value={coach?.id ?? ""}
						onChange={(value) => setCoachId(value || null)}
					/>
					{coach ? (
						<p className="muted small hint">
							{t("workoutForm.coachHint", { name: coach.name })}
						</p>
					) : null}
				</div>
			) : null}
			{message ? <ErrorText>{message}</ErrorText> : null}
			<div className="row">
				<button type="button" className="btn" onClick={onCancel}>
					{t("common.cancel")}
				</button>
				<button
					type="submit"
					className="btn btn-primary grow"
					disabled={pending}
				>
					{submitLabel}
				</button>
			</div>
		</form>
	);
}
