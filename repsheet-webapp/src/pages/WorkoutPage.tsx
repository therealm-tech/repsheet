import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { BlockCard, PlannedBlockCard } from "@/components/BlockCard";
import { BlockSheet, type BlockSheetMode } from "@/components/BlockSheet";
import { PaymentSwitch, PaymentTag } from "@/components/Payment";
import { ReorderableBlock, useDragReorder } from "@/components/Reorder";
import { ShareWithCoaches } from "@/components/ShareWithCoaches";
import { ConfirmButton, ErrorText, Loading, Sheet } from "@/components/ui";
import { WorkoutForm, type WorkoutFormValues } from "@/components/WorkoutForm";
import { api, keys } from "@/lib/api/endpoints";
import { errorMessage } from "@/lib/api/errors";
import type {
	Athlete,
	Author,
	TemplateBlock,
	Workout,
} from "@/lib/api/schemas";
import { formatDay, formatMinutes } from "@/lib/dates";
import { useMe, useUnit } from "@/lib/hooks";
import { moveBlock } from "@/lib/reorder";

interface BlockMove {
	from: number;
	to: number;
	blockId: string;
}

/**
 * A workout the caller logs: their own, or, with `athlete`, one of a profile
 * they manage, logged on its behalf with its unit and history. With
 * `coached`, the athlete has an account and coaches the caller on it: the
 * caller edits it in their own unit, and its deletion stays the athlete's.
 */
export function WorkoutPage({
	workoutId,
	athlete,
	coached = false,
}: {
	workoutId: string;
	athlete?: Athlete;
	coached?: boolean;
}) {
	const { t } = useTranslation();
	const navigate = useNavigate();
	const router = useRouter();
	const queryClient = useQueryClient();
	const unit = useUnit(coached ? undefined : athlete?.weightUnit);
	const managed = athlete !== undefined && !coached;
	const meId = useMe().data?.id ?? "";
	const ownerId = athlete?.id ?? meId;
	const [sheet, setSheet] = useState<BlockSheetMode | null>(null);
	const [editing, setEditing] = useState(false);
	const workout = useQuery({
		queryKey: keys.workout(workoutId),
		queryFn: () => api.workout(workoutId),
	});
	const templateId = workout.data?.templateId ?? null;
	// A profile's sessions are its manager's to read as planned sessions, not
	// as templates of their own.
	const template = useQuery<{
		author: Author | null;
		note: string | null;
		blocks: TemplateBlock[];
	}>({
		queryKey: athlete
			? keys.plannedSession(templateId ?? "")
			: keys.template(templateId ?? ""),
		queryFn: () =>
			athlete
				? api.plannedSession(templateId ?? "")
				: api.template(templateId ?? ""),
		enabled: templateId !== null,
	});
	const coach = template.data?.author ?? null;
	const coaches = useQuery({
		queryKey: [...keys.coaches, 1],
		queryFn: () => api.coaches({ perPage: 100 }),
		enabled: athlete === undefined,
	});
	const myCoaches = coaches.data?.items ?? [];

	const update = useMutation({
		mutationFn: async ({ coachId, ...details }: WorkoutFormValues) => {
			const updated = await api.updateWorkout(workoutId, details);
			if (athlete || coachId === (updated.coaching?.coachId ?? null)) {
				return updated;
			}
			if (coachId) {
				return {
					...updated,
					coaching: await api.setWorkoutCoach(workoutId, coachId),
				};
			}
			await api.removeWorkoutCoach(workoutId);
			return { ...updated, coaching: null };
		},
		onSuccess: (updated) => {
			queryClient.setQueryData(keys.workout(workoutId), updated);
			void queryClient.invalidateQueries({ queryKey: keys.workouts });
			// A new date changes which earlier sessions the comparisons use.
			void queryClient.invalidateQueries({ queryKey: ["performances"] });
			setEditing(false);
		},
	});

	// Applied at once, so that a dropped block stays where it was dropped.
	const reorder = useMutation({
		mutationFn: ({ to, blockId }: BlockMove) =>
			api.moveBlock(workoutId, blockId, to + 1),
		onMutate: async ({ from, to }) => {
			await queryClient.cancelQueries({ queryKey: keys.workout(workoutId) });
			const previous = queryClient.getQueryData<Workout>(
				keys.workout(workoutId),
			);
			if (previous) {
				queryClient.setQueryData(keys.workout(workoutId), {
					...previous,
					blocks: moveBlock(previous.blocks, from, to),
				});
			}
			return { previous };
		},
		onError: (_error, _move, context) => {
			if (context?.previous) {
				queryClient.setQueryData(keys.workout(workoutId), context.previous);
			}
		},
		onSuccess: (updated) => {
			queryClient.setQueryData(keys.workout(workoutId), updated);
		},
	});
	const blocks = workout.data?.blocks ?? [];
	function move(from: number, to: number) {
		const block = blocks[from];
		if (block) {
			reorder.mutate({ from, to, blockId: block.id });
		}
	}
	const drag = useDragReorder(blocks.length, move);

	const remove = useMutation({
		mutationFn: () => api.deleteWorkout(workoutId),
		onSuccess: () => {
			void queryClient.invalidateQueries({ queryKey: keys.workouts });
			if (athlete) {
				void queryClient.invalidateQueries({
					queryKey: keys.plannedSessionWorkouts(templateId ?? ""),
				});
				void navigate({
					to: "/athletes/$athleteId",
					params: { athleteId: athlete.id },
				});
			} else {
				void navigate({ to: "/" });
			}
		},
	});

	// Back to the screen the session was opened from; a session opened
	// directly (shared link, reload) has none, so it falls back to its owner's
	// home.
	function close() {
		if (router.history.canGoBack()) {
			router.history.back();
		} else if (athlete) {
			void navigate({
				to: "/athletes/$athleteId",
				params: { athleteId: athlete.id },
			});
		} else {
			void navigate({ to: "/" });
		}
	}

	if (workout.isPending) {
		return (
			<main className="screen">
				<Loading />
			</main>
		);
	}
	if (workout.isError) {
		return (
			<main className="screen">
				<ErrorText>{t("workout.notFound")}</ErrorText>
				<Link to="/">{t("common.backHome")}</Link>
			</main>
		);
	}

	const w = workout.data;
	const loggedTemplateBlocks = new Set(
		w.blocks.map((b) => b.templateBlockId).filter(Boolean),
	);
	const planned = (template.data?.blocks ?? []).filter(
		(b) => !loggedTemplateBlocks.has(b.id),
	);
	const meta = [
		formatDay(w.performedOn),
		w.durationMinutes === null ? null : formatMinutes(w.durationMinutes),
		athlete
			? athlete.name
			: coach
				? t("workout.plannedBy", { name: coach.name })
				: null,
	]
		.filter(Boolean)
		.join(" · ");

	return (
		<main className="screen with-fab">
			<header className="bar">
				<button
					type="button"
					className="icon-button"
					aria-label={athlete ? t("coaching.back") : t("common.backHome")}
					onClick={close}
				>
					✕
				</button>
				<button
					type="button"
					className="workout-title"
					aria-label={t("workout.editNamed", { name: w.name, meta })}
					onClick={() => setEditing(true)}
				>
					<span className="strong truncate">{w.name}</span>
					<span className="muted small">{meta}</span>
				</button>
				<button
					type="button"
					className="btn btn-primary btn-small desktop-only"
					onClick={() => setSheet({ kind: "new" })}
				>
					{t("workout.addBlock")}
				</button>
				<button
					type="button"
					className="icon-button"
					aria-label={t("workout.edit")}
					onClick={() => setEditing(true)}
				>
					✎
				</button>
			</header>

			{managed ? (
				<p className="logging-for small">
					{t("workout.loggedFor", { name: athlete.name })}
				</p>
			) : null}
			{athlete && w.coaching?.coachId === meId ? (
				<PaymentSwitch
					workoutId={w.id}
					coaching={w.coaching}
					athleteName={athlete.name}
				/>
			) : null}
			{!athlete && w.coaching ? (
				<p className="logging-for small coached-by">
					<span className="grow">
						{t("workout.coachedBy", {
							name:
								myCoaches.find((c) => c.id === w.coaching?.coachId)?.name ?? "",
						})}
					</span>
					<PaymentTag paid={w.coaching.paid} />
				</p>
			) : null}

			<div className="workout-layout">
				<div className="workout-blocks">
					{w.blocks.length === 0 && planned.length === 0 ? (
						<p className="empty">
							{athlete
								? t("workout.emptyFor", { name: athlete.name })
								: t("workout.empty")}
						</p>
					) : null}

					{reorder.isError ? (
						<ErrorText>
							{errorMessage(reorder.error, { fallback: "saveFailed" })}
						</ErrorText>
					) : null}
					{w.blocks.map((block, i) => {
						const card = (
							<BlockCard
								key={block.id}
								block={block}
								workoutId={w.id}
								ownerId={ownerId}
								unit={unit}
								managed={managed}
								coached={coached}
								onOpen={() => {
									const templateBlock = template.data?.blocks.find(
										(b) => b.id === block.templateBlockId,
									);
									setSheet({
										kind: "edit",
										block,
										...(templateBlock ? { templateBlock } : {}),
									});
								}}
							/>
						);
						return w.blocks.length > 1 ? (
							<ReorderableBlock
								key={block.id}
								index={i}
								count={w.blocks.length}
								reorder={drag}
								onMove={(to) => move(i, to)}
							>
								{card}
							</ReorderableBlock>
						) : (
							card
						);
					})}
					{planned.map((block, i) => (
						<PlannedBlockCard
							key={block.id}
							block={block}
							index={w.blocks.length + i + 1}
							coach={coach}
							unit={unit}
							onOpen={() => setSheet({ kind: "new", templateBlock: block })}
						/>
					))}
				</div>

				<div className="workout-aside">
					{coach && template.data?.note ? (
						<p className="workout-note">{template.data.note}</p>
					) : null}
					{w.note ? <p className="workout-note">{w.note}</p> : null}
					{athlete ? null : <ShareWithCoaches workoutId={w.id} />}
					<div className="stack-tight workout-actions">
						{athlete ? null : (
							<Link
								to="/templates/new"
								search={{ fromWorkout: w.id }}
								className="btn"
							>
								{t("workout.createTemplate")}
							</Link>
						)}
						{coached ? null : (
							<ConfirmButton
								label={t("workout.delete")}
								confirmLabel={t("common.confirmDelete")}
								onConfirm={() => remove.mutate()}
								disabled={remove.isPending}
							/>
						)}
					</div>
				</div>
			</div>

			<div className="fab mobile-only">
				<button
					type="button"
					className="btn btn-primary btn-fab"
					onClick={() => setSheet({ kind: "new" })}
				>
					{t("workout.addBlock")}
				</button>
			</div>

			{editing ? (
				<Sheet title={t("workout.edit")} onClose={() => setEditing(false)}>
					<h2 className="display sheet-title">{t("workout.edit")}</h2>
					<div className="sheet-body">
						<WorkoutForm
							title={t("workout.edit")}
							submitLabel={t("common.save")}
							withNote
							coaches={myCoaches}
							initial={{ ...w, coachId: w.coaching?.coachId ?? null }}
							pending={update.isPending}
							error={
								update.isError
									? errorMessage(update.error, { fallback: "updateFailed" })
									: null
							}
							onCancel={() => {
								update.reset();
								setEditing(false);
							}}
							onSubmit={(values) => update.mutate(values)}
						/>
					</div>
				</Sheet>
			) : null}

			{sheet ? (
				<BlockSheet
					workoutId={w.id}
					mode={sheet}
					coach={athlete ? null : coach}
					athlete={
						athlete && coached
							? { id: athlete.id, name: athlete.name }
							: (athlete ?? null)
					}
					coached={coached}
					onClose={() => setSheet(null)}
				/>
			) : null}
		</main>
	);
}
