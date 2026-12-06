/*
 * The Progression tab's arithmetic: what changed over a period, from the
 * points the API returns per exercise (`GET /v1/exercise-progressions`).
 */

import i18n from "@/i18n";
import type { Metric, ProgressionPoint, WeightUnit } from "@/lib/api/schemas";
import { parseDay, toDay } from "@/lib/dates";
import {
	formatDistance,
	formatDuration,
	formatWeight,
	round2,
} from "@/lib/units";

export const PERIODS = ["weeks4", "months3", "all"] as const;
export type Period = (typeof PERIODS)[number];

/** `none`: not performed in the period. */
export type Trend = "up" | "flat" | "down" | "none";

/**
 * The first day of the period that ends `today`, or null for the whole
 * history. The API returns every point of the last 100 days, so no period
 * reaches further back.
 */
export function periodStart(period: Period, today: string): string | null {
	const day = parseDay(today);
	switch (period) {
		case "weeks4":
			return toDay(
				new Date(day.getFullYear(), day.getMonth(), day.getDate() - 28),
			);
		case "months3":
			return toDay(
				new Date(day.getFullYear(), day.getMonth() - 3, day.getDate()),
			);
		case "all":
			return null;
	}
}

export interface PeriodProgress {
	trend: Trend;
	/** The latest value, whatever the period; null when there is none. */
	current: number | null;
	/** The latest value minus the one the period starts from; null when not performed in it. */
	delta: number | null;
	/** What the sparkline draws: the point the period starts from and those after it, or every point when not performed in it. */
	points: ProgressionPoint[];
}

/**
 * Progress over a period, from points sorted oldest first. The period starts
 * from the latest point before it, or from its own first one when there is
 * none; the whole history starts from the first point.
 */
export function progressOver(
	points: ProgressionPoint[],
	period: Period,
	today: string,
): PeriodProgress {
	const last = points[points.length - 1];
	if (!last) {
		return { trend: "none", current: null, delta: null, points };
	}
	const start = periodStart(period, today);
	const firstIn =
		start === null ? 0 : points.findIndex((p) => p.performedOn >= start);
	if (firstIn === -1) {
		return { trend: "none", current: last.value, delta: null, points };
	}
	const shown = points.slice(Math.max(0, firstIn - 1));
	const delta = round2(last.value - (shown[0]?.value ?? last.value));
	return {
		trend: delta > 0 ? "up" : delta < 0 ? "down" : "flat",
		current: last.value,
		delta,
		points: shown,
	};
}

export type TrendCounts = Record<Exclude<Trend, "none"> | "all", number>;

/** How many exercises each counter shows; one not performed in the period counts in `all` only. */
export function countTrends(trends: Trend[]): TrendCounts {
	const counts: TrendCounts = { all: trends.length, up: 0, flat: 0, down: 0 };
	for (const trend of trends) {
		if (trend !== "none") {
			counts[trend] += 1;
		}
	}
	return counts;
}

export function formatMetricValue(
	metric: Metric,
	value: number,
	unit: WeightUnit,
): string {
	switch (metric) {
		case "load":
			return formatWeight(value, unit);
		case "reps":
			return i18n.t("cell.reps", { count: value });
		case "time":
			return formatDuration(value);
		case "distance":
			return formatDistance(value);
	}
}

/** "+2,5 kg", "−1 reps", "=" when nothing changed. */
export function formatMetricDelta(
	metric: Metric,
	delta: number,
	unit: WeightUnit,
): string {
	if (delta === 0) {
		return "=";
	}
	const sign = delta > 0 ? "+" : "−";
	return `${sign}${formatMetricValue(metric, Math.abs(delta), unit)}`;
}

/** Folds case and accents, so "developpe" finds "Développé". */
export function fold(text: string): string {
	return text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();
}

export interface Spark {
	path: string;
	end: { x: number; y: number };
}

/**
 * A sparkline through `values`, evenly spaced, inside a `width` × `height`
 * box with `inset` on each side; a flat or single value sits mid-height.
 */
export function sparkline(
	values: number[],
	width: number,
	height: number,
	inset: number,
): Spark | null {
	if (values.length === 0) {
		return null;
	}
	const lo = Math.min(...values);
	const hi = Math.max(...values);
	const innerW = width - 2 * inset;
	const innerH = height - 2 * inset;
	const coords = values.map((v, i) => ({
		x:
			inset +
			(values.length === 1 ? innerW : (i / (values.length - 1)) * innerW),
		y: inset + (1 - (hi === lo ? 0.5 : (v - lo) / (hi - lo))) * innerH,
	}));
	const path = coords
		.map(({ x, y }, i) => `${i === 0 ? "M" : "L"}${round2(x)},${round2(y)}`)
		.join("");
	const end = coords[coords.length - 1] ?? { x: 0, y: 0 };
	return { path, end: { x: round2(end.x), y: round2(end.y) } };
}
