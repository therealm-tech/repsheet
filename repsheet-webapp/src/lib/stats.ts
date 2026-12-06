import i18n from "@/i18n";
import type {
	Load,
	Mode,
	Performance,
	WeightUnit,
	WorkoutSet,
} from "@/lib/api/schemas";
import {
	formatDistance,
	formatDuration,
	formatWeight,
	round2,
} from "@/lib/units";

export interface Point {
	date: string;
	value: number;
}

/** What progress means for an exercise counted in a mode. */
export type Metric = "load" | "reps" | "time" | "distance";

/** Heaviest load for weighted reps; most reps, longest time or distance otherwise. */
export function metricFor(mode: Mode, load: Load): Metric {
	if (mode === "reps") {
		return load === "required" ? "load" : "reps";
	}
	return mode;
}

function metricValue(metric: Metric, set: WorkoutSet): number | null {
	switch (metric) {
		case "load":
			return set.weightKg;
		case "reps":
			return set.reps;
		case "time":
			return set.durationSeconds;
		case "distance":
			return set.distanceMeters;
	}
}

/** The best working value of each performance, oldest first. Warm-ups never count. */
export function progression(
	metric: Metric,
	performances: Performance[],
): Point[] {
	return (
		performances
			.flatMap((p) => {
				const values = p.sets.flatMap((s) => {
					const v = s.warmup ? null : metricValue(metric, s);
					return v === null ? [] : [v];
				});
				return values.length === 0
					? []
					: [{ date: p.performedOn, value: Math.max(...values) }];
			})
			// The API lists newest first; reversing keeps same-day sessions in creation order.
			.reverse()
			.sort((a, b) => a.date.localeCompare(b.date))
	);
}

/** The best working set for the metric; for the heaviest load, most reps breaks ties. */
export function bestSet(
	metric: Metric,
	performances: Performance[],
): WorkoutSet | null {
	let best: WorkoutSet | null = null;
	for (const set of performances.flatMap((p) => p.sets)) {
		if (set.warmup || metricValue(metric, set) === null) {
			continue;
		}
		if (best === null) {
			best = set;
			continue;
		}
		const a = metricValue(metric, set) ?? 0;
		const b = metricValue(metric, best) ?? 0;
		if (
			a > b ||
			(a === b && metric === "load" && (set.reps ?? 0) > (best.reps ?? 0))
		) {
			best = set;
		}
	}
	return best;
}

/**
 * The work done over the working sets, in the metric's unit: reps × kg for a
 * loaded exercise, reps, seconds or metres otherwise, both sides counted for a
 * unilateral one. Null when there is nothing to count, or when bodyweight reps
 * carry an extra load or an assistance: the bodyweight is not recorded, so
 * neither can be added to it.
 */
export function volume(
	metric: Metric,
	unilateral: boolean,
	sets: WorkoutSet[],
): number | null {
	const working = sets.filter((s) => !s.warmup);
	if (metric === "reps" && working.some((s) => (s.weightKg ?? 0) !== 0)) {
		return null;
	}
	const total = working.reduce(
		(sum, s) =>
			sum +
			(metric === "load"
				? (s.reps ?? 0) * (s.weightKg ?? 0)
				: (metricValue(metric, s) ?? 0)),
		0,
	);
	return total > 0 ? round2(total * (unilateral ? 2 : 1)) : null;
}

/** The largest tonnage lifted in one performance. */
export function bestVolume(
	performances: Performance[],
	unilateral: boolean,
): number | null {
	const volumes = performances.flatMap((p) => {
		const v = volume("load", unilateral, p.sets);
		return v === null ? [] : [v];
	});
	return volumes.length === 0 ? null : Math.max(...volumes);
}

export function formatMetric(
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

/** "+2,5 kg", "−15 s", "+3 reps": the sign always shown. */
export function formatDelta(
	metric: Metric,
	delta: number,
	unit: WeightUnit,
): string {
	return `${delta > 0 ? "+" : "−"}${formatMetric(metric, Math.abs(delta), unit)}`;
}
