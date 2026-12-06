import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ExerciseActions } from "@/components/ExerciseActions";
import { ExerciseLabelsEditor } from "@/components/ExerciseLabels";
import { ChartLegend, ProgressChart } from "@/components/ProgressChart";
import {
	HEAT_LEVELS,
	SessionGrid,
	type SessionRow,
} from "@/components/SessionGrid";
import { Empty, ErrorText, Segmented } from "@/components/ui";
import i18n from "@/i18n";
import { api, keys } from "@/lib/api/endpoints";
import type {
	BlockKind,
	Equipment,
	GripFilter,
	Load,
	Mode,
	WeightUnit,
	WorkoutSet,
} from "@/lib/api/schemas";
import {
	describeExercise,
	equipmentLabel,
	formatSet,
	gripLabel,
	gripTag,
	kindLabel,
	modeIn,
	modeInLower,
} from "@/lib/blocks";
import { gripFilter } from "@/lib/choices";
import { formatShortDay } from "@/lib/dates";
import { useMe, useUnit } from "@/lib/hooks";
import {
	bestSet,
	bestVolume,
	type Change,
	formatDelta,
	formatMetric,
	kindsOf,
	type Measure,
	measureAll,
	measureMetric,
	measuresFor,
	measureValue,
	metricFor,
	recordSets,
} from "@/lib/stats";
import { formatWeight, kgToUnit } from "@/lib/units";

const HISTORY_SIZE = 100;

/** A record spells out bare reps ("25 reps"), which a history line leaves implicit. */
function formatRecord(
	mode: Mode,
	load: Load,
	set: WorkoutSet,
	unit: WeightUnit,
): string {
	return mode === "reps" && set.weightKg === null
		? i18n.t("cell.reps", { count: set.reps ?? 0 })
		: formatSet(mode, load, set, unit);
}

/**
 * The value the page shows first: the one picked, else the latest
 * performance's while the exercise still offers it, else the default one.
 */
function shownFirst<T>(
	picked: T | null,
	latest: T | undefined,
	options: readonly T[],
	fallback: T,
): T {
	if (picked !== null) {
		return picked;
	}
	return latest !== undefined && options.includes(latest) ? latest : fallback;
}

/** "+2,5 kg", "=", "1er": a change as the grid's last column shows it. */
function formatChange(change: Change, unit: WeightUnit): string {
	switch (change.kind) {
		case "first":
			return i18n.t("chart.first");
		case "same":
			return "=";
		case "delta":
			return formatDelta(change.metric, change.delta, unit);
	}
}

/** The same change, spelled out under the selected performance's value. */
function describeChange(
	change: Change,
	kind: BlockKind,
	unit: WeightUnit,
): string {
	switch (change.kind) {
		case "first":
			return i18n.t("chart.firstOfKind", {
				kind: kindLabel(kind).toLocaleLowerCase(),
			});
		case "same":
			return i18n.t("chart.sameAsPrevious");
		case "delta":
			return i18n.t("chart.versusPrevious", {
				delta: formatDelta(change.metric, change.delta, unit),
			});
	}
}

function isUp(change: Change): boolean {
	return change.kind === "delta" && change.delta > 0;
}

export function ExerciseDetailPage({ exerciseId }: { exerciseId: string }) {
	const { t } = useTranslation();
	const unit = useUnit();
	const meId = useMe().data?.id ?? "";
	const exercise = useQuery({
		queryKey: keys.exercise(exerciseId),
		queryFn: () => api.exercise(exerciseId),
	});
	const performances = useQuery({
		queryKey: keys.performances(exerciseId, HISTORY_SIZE),
		queryFn: () => api.performances(exerciseId, { perPage: HISTORY_SIZE }),
	});
	const [chosenMode, setChosenMode] = useState<Mode | null>(null);
	const [chosenEquipment, setChosenEquipment] = useState<Equipment | null>(
		null,
	);
	const [chosenGrip, setChosenGrip] = useState<GripFilter | null>(null);
	const [chosenMeasure, setChosenMeasure] = useState<Measure | null>(null);
	const [chosenKind, setChosenKind] = useState<BlockKind | null>(null);
	const [selectedId, setSelectedId] = useState<string | null>(null);

	if (exercise.isError) {
		return (
			<main className="screen">
				<ErrorText>{t("exercise.notFound")}</ErrorText>
				<Link to="/progress">{t("exercise.back")}</Link>
			</main>
		);
	}

	const ex = exercise.data;
	const items = performances.data?.items ?? [];
	const load = ex?.load ?? "required";
	const modes = ex?.modes ?? [];
	const latest = items[0];
	const mode = shownFirst(
		chosenMode,
		latest?.mode,
		modes,
		ex?.defaultMode ?? "reps",
	);
	const equipmentOptions = ex?.equipment ?? [];
	const equipment = shownFirst(
		chosenEquipment,
		latest?.equipment,
		equipmentOptions,
		ex?.defaultEquipment ?? "other",
	);
	// The history logged with no grip forms a series of its own.
	const gripOptions: GripFilter[] = [
		...(ex?.grips ?? []),
		...(items.some((p) => p.grip === null) ? ["none" as const] : []),
	];
	const grip = shownFirst(
		chosenGrip,
		latest ? gripFilter(latest.grip) : undefined,
		gripOptions,
		gripFilter(ex?.defaultGrip ?? null),
	);
	// Loads lifted with different equipment or another grip are not
	// comparable: progress, records and volume only ever look at one of each.
	const comparable = items.filter(
		(p) => p.equipment === equipment && gripFilter(p.grip) === grip,
	);
	const inMode = comparable.filter((p) => p.mode === mode);
	const metric = metricFor(mode, load);
	const records = [mode, ...modes.filter((m) => m !== mode)].flatMap((m) => {
		const set = bestSet(
			metricFor(m, load),
			comparable.filter((p) => p.mode === m),
		);
		return set ? [{ mode: m, set }] : [];
	});
	const bestTonnage = metric === "load" ? bestVolume(inMode) : null;
	const multiMode = modes.length > 1;
	const multiEquipment = equipmentOptions.length > 1;
	const multiGrip = gripOptions.length > 1;

	const measures = inMode.length > 0 ? measuresFor(metric) : [];
	const measure =
		chosenMeasure !== null && measures.includes(chosenMeasure)
			? chosenMeasure
			: "best";
	const valueMetric = measureMetric(measure, metric);
	const measureTitle =
		measure === "best" ? t(`metrics.${metric}`) : t(`measureTitles.${measure}`);
	const kinds = kindsOf(items);
	const kind =
		chosenKind !== null && kinds.includes(chosenKind) ? chosenKind : null;
	const shown = items.filter((p) => kind === null || p.blockKind === kind);
	// Each performance is compared with the previous one of its kind, whatever the filter shows.
	const measured = measureAll(measure, metric, inMode).filter(
		(m) => kind === null || m.performance.blockKind === kind,
	);
	const byId = new Map(measured.map((m) => [m.performance.blockExerciseId, m]));
	const selected =
		(selectedId === null ? undefined : byId.get(selectedId)) ?? measured[0];
	const points = measured
		.map((m) => ({
			id: m.performance.blockExerciseId,
			date: m.performance.performedOn,
			kind: m.performance.blockKind,
			value: valueMetric === "load" ? kgToUnit(m.value, unit) : m.value,
		}))
		.reverse();
	const chartKinds = kindsOf(measured.map((m) => m.performance));
	const recorded =
		measure === "best" ? recordSets(metric, inMode) : new Set<WorkoutSet>();

	const charted = new Set(inMode.map((p) => p.blockExerciseId));
	const cellValue = (set: WorkoutSet) => measureValue(measure, metric, [set]);
	const heated = shown
		.filter((p) => charted.has(p.blockExerciseId))
		.flatMap((p) =>
			p.sets.flatMap((s) => {
				const value = cellValue(s);
				return value === null ? [] : [value];
			}),
		);
	const low = Math.min(...heated);
	const high = Math.max(...heated);
	const heat = (value: number) =>
		high === low
			? Math.floor(HEAT_LEVELS / 2)
			: Math.round(((value - low) / (high - low)) * (HEAT_LEVELS - 1));
	const rows: SessionRow[] = shown.map((p) => {
		const inSeries = charted.has(p.blockExerciseId);
		const entry = byId.get(p.blockExerciseId);
		return {
			performance: p,
			cells: p.sets.map((s) => {
				const value = inSeries ? cellValue(s) : null;
				return {
					key: `round-${s.round}`,
					text: formatSet(p.mode, load, s, unit),
					warmup: s.warmup,
					heat: value === null ? null : heat(value),
					record: recorded.has(s),
				};
			}),
			tags: [
				...(p.mode !== mode ? [modeIn(p.mode)] : []),
				...(p.equipment !== equipment ? [equipmentLabel(p.equipment)] : []),
				...(gripFilter(p.grip) !== grip ? [gripTag(p.grip)] : []),
			],
			change: entry
				? { text: formatChange(entry.change, unit), up: isUp(entry.change) }
				: null,
			selectable: entry !== undefined,
		};
	});

	return (
		<main className="screen">
			<header className="bar">
				<Link
					to="/progress"
					className="icon-button"
					aria-label={t("exercise.back")}
				>
					‹
				</Link>
				<h1 className="display page-title center grow">{ex?.name ?? "…"}</h1>
				<span className="icon-spacer" />
			</header>
			<div className="two-col">
				<div className="col-side">
					{ex ? (
						<p className="muted small">{describeExercise(ex).join(" · ")}</p>
					) : null}
					{ex ? (
						<ExerciseLabelsEditor key={`labels-${ex.id}`} exercise={ex} />
					) : null}
					{ex ? (
						<ExerciseActions key={`actions-${ex.id}`} exercise={ex} />
					) : null}

					{multiMode ? (
						<Segmented
							label={t("exercise.modeShown")}
							value={mode}
							onChange={setChosenMode}
							options={modes.map((m) => ({ value: m, label: modeIn(m) }))}
						/>
					) : null}

					{multiEquipment ? (
						<Segmented
							label={t("exercise.equipmentShown")}
							value={equipment}
							onChange={setChosenEquipment}
							options={equipmentOptions.map((e) => ({
								value: e,
								label: equipmentLabel(e),
							}))}
						/>
					) : null}

					{multiGrip ? (
						<Segmented
							label={t("exercise.gripShown")}
							value={grip}
							onChange={setChosenGrip}
							options={gripOptions.map((g) => ({
								value: g,
								label: g === "none" ? t("exercise.gripUnknown") : gripLabel(g),
							}))}
						/>
					) : null}

					{performances.isSuccess && items.length === 0 ? (
						<Empty>{t("exercise.noSets")}</Empty>
					) : null}

					{measures.length > 1 ? (
						<Segmented
							label={t("chart.measureShown")}
							value={measure}
							onChange={setChosenMeasure}
							options={measures.map((m) => ({
								value: m,
								label:
									m === "best"
										? t(`measures.best.${metric}`)
										: t(`measures.${m}`),
							}))}
						/>
					) : null}

					{kinds.length > 1 ? (
						<fieldset
							className="chips filter-chips field-group"
							aria-label={t("chart.blocksShown")}
						>
							{[null, ...kinds].map((k) => (
								<button
									key={k ?? "all"}
									type="button"
									className={k === kind ? "chip on" : "chip"}
									aria-pressed={k === kind}
									onClick={() => setChosenKind(k)}
								>
									{k === null ? t("chart.allBlocks") : kindLabel(k)}
								</button>
							))}
						</fieldset>
					) : null}

					{selected ? (
						<section className="card chart-card" aria-label={measureTitle}>
							<span className="muted small">
								{t("chart.selected", {
									measure: measureTitle,
									day: formatShortDay(selected.performance.performedOn),
									kind: kindLabel(selected.performance.blockKind),
								})}
							</span>
							<div className="row">
								<b className="display big-number">
									{formatMetric(valueMetric, selected.value, unit)}
								</b>
								<span className="grow" />
								<span
									className={isUp(selected.change) ? "small up" : "small down"}
								>
									{describeChange(
										selected.change,
										selected.performance.blockKind,
										unit,
									)}
								</span>
							</div>
							<ProgressChart
								points={points}
								selectedId={selected.performance.blockExerciseId}
								label={measureTitle}
							/>
							{chartKinds.length > 1 ? (
								<ChartLegend
									kinds={chartKinds.map((k) => ({
										kind: k,
										label: kindLabel(k),
									}))}
								/>
							) : null}
						</section>
					) : null}

					{records.length > 0 ? (
						<div className="row stats">
							{records.map((record) => (
								<div key={record.mode} className="card stat">
									<span className="muted small">
										{multiMode
											? t("exercise.recordIn", {
													mode: modeInLower(record.mode),
												})
											: t("exercise.record")}
									</span>
									<b>{formatRecord(record.mode, load, record.set, unit)}</b>
								</div>
							))}
							{bestTonnage !== null ? (
								<div className="card stat">
									<span className="muted small">
										{t("exercise.bestVolume")}
									</span>
									<b>{formatWeight(bestTonnage, unit)}</b>
								</div>
							) : null}
						</div>
					) : null}
				</div>
				{items.length > 0 ? (
					<section
						className="stack-tight col-main"
						aria-labelledby="history-title"
					>
						<h2 id="history-title" className="display section-title">
							{t("nav.history")}
						</h2>
						<SessionGrid
							rows={rows}
							selectedId={selected?.performance.blockExerciseId ?? null}
							onSelect={setSelectedId}
							ownerId={meId}
							exerciseName={ex?.name ?? ""}
							heatLegend={t(
								measure === "best" ? `heat.${metric}` : `heat.${measure}`,
							)}
							recordLegend={recorded.size > 0}
						/>
					</section>
				) : null}
			</div>
		</main>
	);
}
