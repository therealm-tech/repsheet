import { Link } from "@tanstack/react-router";
import { Fragment } from "react";
import { useTranslation } from "react-i18next";
import { CommentThread } from "@/components/CommentThread";
import { KindTag } from "@/components/ui";
import type { Performance } from "@/lib/api/schemas";
import { formatMonth, formatShortDay } from "@/lib/dates";

/** Levels of the cells' shade, from the lowest value shown to the highest. */
export const HEAT_LEVELS = 6;

export interface SessionCell {
	key: string;
	text: string;
	warmup: boolean;
	/** 0 to HEAT_LEVELS - 1; null for a cell outside the scale. */
	heat: number | null;
	record: boolean;
}

export interface SessionRow {
	performance: Performance;
	cells: SessionCell[];
	/** The mode, equipment or grip of a performance off the charted series. */
	tags: string[];
	change: { text: string; up: boolean } | null;
	/** Whether the row has a point on the chart to select. */
	selectable: boolean;
}

interface Month {
	label: string;
	rows: SessionRow[];
}

function byMonth(rows: SessionRow[]): Month[] {
	const months: Month[] = [];
	for (const row of rows) {
		const label = formatMonth(row.performance.performedOn);
		const current = months[months.length - 1];
		if (current?.label === label) {
			current.rows.push(row);
		} else {
			months.push({ label, rows: [row] });
		}
	}
	return months;
}

function cellClass(cell: SessionCell): string {
	return [
		"session-cell",
		cell.warmup ? "warmup" : null,
		cell.heat === null ? null : `heat-${cell.heat}`,
		cell.record ? "record" : null,
	]
		.filter(Boolean)
		.join(" ");
}

/**
 * The history as a grid, newest first: one row per performance, one cell per
 * set. The day opens the workout; the values select the performance on the
 * chart.
 */
export function SessionGrid({
	rows,
	selectedId,
	onSelect,
	ownerId,
	exerciseName,
	heatLegend,
	recordLegend,
}: {
	rows: SessionRow[];
	selectedId: string | null;
	onSelect: (blockExerciseId: string) => void;
	ownerId: string;
	exerciseName: string;
	heatLegend: string;
	recordLegend: boolean;
}) {
	const { t } = useTranslation();
	return (
		<>
			<div className="card sessions">
				<div className="sessions-head" aria-hidden="true">
					<span>{t("sessions.session")}</span>
					<span>{t("sessions.sets")}</span>
					<span className="end">{t("sessions.change")}</span>
				</div>
				{byMonth(rows).map((month) => (
					<section key={month.label} aria-label={month.label}>
						<h3 className="display sessions-month">{month.label}</h3>
						<ul>
							{month.rows.map((row) => (
								<SessionItem
									key={row.performance.blockExerciseId}
									row={row}
									selected={row.performance.blockExerciseId === selectedId}
									onSelect={onSelect}
									ownerId={ownerId}
									exerciseName={exerciseName}
								/>
							))}
						</ul>
					</section>
				))}
			</div>
			<div className="sessions-legend">
				<span className="row-tight">
					<span className="heat-swatch" />
					{heatLegend}
				</span>
				{recordLegend ? (
					<span className="row-tight">
						<span className="record-swatch" />
						{t("sessions.record")}
					</span>
				) : null}
				<span>{t("sessions.changeLegend")}</span>
			</div>
		</>
	);
}

function SessionItem({
	row,
	selected,
	onSelect,
	ownerId,
	exerciseName,
}: {
	row: SessionRow;
	selected: boolean;
	onSelect: (blockExerciseId: string) => void;
	ownerId: string;
	exerciseName: string;
}) {
	const { t } = useTranslation();
	const p = row.performance;
	const day = formatShortDay(p.performedOn);
	const cellText = (cell: SessionCell) =>
		cell.warmup ? `${t("exercise.warmupShort")} ${cell.text}` : cell.text;
	const values = (
		<>
			<span className="session-sets">
				{row.cells.map((cell, i) => (
					<Fragment key={cell.key}>
						{i > 0 ? " " : null}
						<span className={cellClass(cell)}>{cellText(cell)}</span>
					</Fragment>
				))}
			</span>
			<span className={row.change?.up ? "session-change up" : "session-change"}>
				{row.change?.text}
			</span>
		</>
	);
	return (
		<li
			className={[
				"session",
				selected ? "selected" : null,
				row.tags.length > 0 ? "other-mode" : null,
			]
				.filter(Boolean)
				.join(" ")}
		>
			<div className="session-line">
				<Link
					to="/workouts/$workoutId"
					params={{ workoutId: p.workoutId }}
					className="session-day"
					aria-label={t("sessions.openWorkout", { day })}
				>
					<span className="session-date">{day}</span>
					{p.blockKind === "simple" ? null : <KindTag kind={p.blockKind} />}
				</Link>
				{row.selectable ? (
					<button
						type="button"
						className="session-values"
						aria-pressed={selected}
						aria-label={t("sessions.row", {
							day,
							sets: row.cells.map(cellText).join(", "),
							change: row.change?.text ?? "",
						})}
						onClick={() => onSelect(p.blockExerciseId)}
					>
						{values}
					</button>
				) : (
					<div className="session-values">{values}</div>
				)}
			</div>
			{row.tags.length > 0 ? (
				<span className="row-tight session-tags">
					{row.tags.map((tag) => (
						<span key={tag} className="tag">
							{tag}
						</span>
					))}
				</span>
			) : null}
			<CommentThread
				comments={p.comments}
				ownerId={ownerId}
				subject={{ name: exerciseName }}
			/>
		</li>
	);
}
