import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Empty, ErrorText, Loading, Segmented } from "@/components/ui";
import i18n from "@/i18n";
import { allExerciseProgressions, keys } from "@/lib/api/endpoints";
import type { ExerciseProgression, WeightUnit } from "@/lib/api/schemas";
import { equipmentLabel, gripLabel, kindLabel } from "@/lib/blocks";
import { formatAgo, today } from "@/lib/dates";
import { useUnit } from "@/lib/hooks";
import {
	countTrends,
	fold,
	PERIODS,
	type Period,
	type PeriodProgress,
	progressOver,
	sparkline,
} from "@/lib/progress";
import { formatDelta, formatMetric } from "@/lib/stats";

const SPARK = { width: 64, height: 28, inset: 3 };

const TREND_FILTERS = ["all", "up", "flat", "down"] as const;
type TrendFilter = (typeof TREND_FILTERS)[number];

interface Row {
	item: ExerciseProgression;
	progress: PeriodProgress;
}

function Sparkline({ values, up }: { values: number[]; up: boolean }) {
	const spark = sparkline(values, SPARK.width, SPARK.height, SPARK.inset);
	return (
		<svg
			className={up ? "sparkline up-line" : "sparkline"}
			width={SPARK.width}
			height={SPARK.height}
			viewBox={`0 0 ${SPARK.width} ${SPARK.height}`}
			aria-hidden="true"
		>
			{spark ? (
				<>
					<path d={spark.path} />
					<circle cx={spark.end.x} cy={spark.end.y} r="2.5" />
				</>
			) : null}
		</svg>
	);
}

/** The series' equipment, its mode and grip where the exercise offers several, its block kind unless simple, and when it was last done: "Barre · temps · Circuit · il y a 3 j". */
function describeSeries(item: ExerciseProgression): string {
	const { exercise } = item;
	return [
		equipmentLabel(item.equipment),
		exercise.modes.length > 1 ? i18n.t(`modesLower.${item.mode}`) : null,
		exercise.grips.length > 1 && item.grip ? gripLabel(item.grip) : null,
		item.blockKind === "simple" ? null : kindLabel(item.blockKind),
		formatAgo(item.lastPerformedOn),
	]
		.filter((part): part is string => part !== null)
		.join(" · ");
}

function ProgressRow({ row, unit }: { row: Row; unit: WeightUnit }) {
	const { t } = useTranslation();
	const { item, progress } = row;
	const value =
		progress.current === null
			? "—"
			: formatMetric(item.metric, progress.current, unit);
	const delta =
		progress.delta === null
			? t("progress.notDone")
			: formatDelta(item.metric, progress.delta, unit);
	const meta = describeSeries(item);
	return (
		<li>
			<Link
				to="/exercises/$exerciseId"
				params={{ exerciseId: item.exercise.id }}
				className={
					progress.trend === "none"
						? "list-item progress-row not-done"
						: "list-item progress-row"
				}
				aria-label={t("progress.row", {
					name: item.exercise.name,
					value,
					delta,
				})}
			>
				<span className="grow progress-name">
					<span className="strong truncate" title={item.exercise.name}>
						{item.exercise.name}
					</span>
					<span className="muted small truncate" title={meta}>
						{meta}
					</span>
				</span>
				<Sparkline
					values={progress.points.map((p) => p.value)}
					up={progress.trend === "up"}
				/>
				<span className="progress-figures">
					<b>{value}</b>
					<span className={progress.trend === "up" ? "small up" : "small down"}>
						{delta}
					</span>
				</span>
				<span className="accent" aria-hidden="true">
					›
				</span>
			</Link>
		</li>
	);
}

/** The exercises the user performed, how each moved over a period, and the way to the catalogue. */
export function ProgressPage() {
	const { t } = useTranslation();
	const unit = useUnit();
	const [query, setQuery] = useState("");
	const [period, setPeriod] = useState<Period>("weeks4");
	const [trend, setTrend] = useState<TrendFilter>("all");
	const [label, setLabel] = useState<string | null>(null);
	const progressions = useQuery({
		queryKey: keys.exerciseProgressions,
		queryFn: allExerciseProgressions,
	});
	const items = progressions.data ?? [];
	const labels = [...new Set(items.flatMap((item) => item.labels))].sort(
		(a, b) => fold(a).localeCompare(fold(b)),
	);
	const needle = fold(query.trim());
	const now = today();
	const rows: Row[] = items
		.filter(
			(item) =>
				(label === null || item.labels.includes(label)) &&
				fold(item.exercise.name).includes(needle),
		)
		.map((item) => ({
			item,
			progress: progressOver(item.points, period, now),
		}));
	const counts = countTrends(rows.map((row) => row.progress.trend));
	const shown = rows.filter(
		(row) => trend === "all" || row.progress.trend === trend,
	);

	return (
		<main className="screen narrow">
			<header className="bar">
				<h1 className="display page-title">{t("nav.progress")}</h1>
			</header>
			{progressions.isError ? (
				<ErrorText>{t("progress.loadFailed")}</ErrorText>
			) : null}
			{progressions.isPending ? <Loading /> : null}
			{progressions.isSuccess && items.length === 0 ? (
				<>
					<Empty>{t("progress.empty")}</Empty>
					<Link to="/" className="btn btn-primary">
						{t("home.logWorkout")}
					</Link>
				</>
			) : null}
			{items.length > 0 ? (
				<>
					<input
						className="input"
						type="search"
						placeholder={t("picker.search")}
						aria-label={t("picker.search")}
						value={query}
						onChange={(e) => setQuery(e.target.value)}
					/>
					<Segmented
						label={t("progress.period")}
						value={period}
						onChange={setPeriod}
						options={PERIODS.map((p) => ({
							value: p,
							label: t(`progress.periods.${p}`),
						}))}
					/>
					<fieldset className="trend-counters field-group">
						<legend className="sr-only">{t("progress.trend")}</legend>
						{TREND_FILTERS.map((filter) => (
							<button
								key={filter}
								type="button"
								className={
									trend === filter ? "trend-counter on" : "trend-counter"
								}
								aria-pressed={trend === filter}
								onClick={() => setTrend(filter)}
							>
								<b className={filter === "up" ? "display up" : "display"}>
									{counts[filter]}
								</b>
								<span>{t(`progress.trends.${filter}`)}</span>
							</button>
						))}
					</fieldset>
					{labels.length > 0 ? (
						<fieldset
							className="chips field-group"
							aria-label={t("labels.filter")}
						>
							{labels.map((name) => (
								<button
									key={name}
									type="button"
									className={
										label === name ? "chip chip-label on" : "chip chip-label"
									}
									aria-pressed={label === name}
									onClick={() => setLabel(label === name ? null : name)}
								>
									{name}
								</button>
							))}
						</fieldset>
					) : null}
					<p className="muted small strong">
						{t("progress.caption", {
							count: shown.length,
							period: t(`progress.deltaOver.${period}`),
						})}
					</p>
					{shown.length > 0 ? (
						<ul className="card list">
							{shown.map((row) => (
								<ProgressRow key={row.item.exercise.id} row={row} unit={unit} />
							))}
						</ul>
					) : (
						<Empty>{t("progress.noMatch")}</Empty>
					)}
				</>
			) : null}
			<Link to="/exercises" className="btn">
				{t("progress.catalog")}
			</Link>
		</main>
	);
}
