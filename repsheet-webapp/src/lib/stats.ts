import i18n from "@/i18n";
import {
	type BlockKind,
	BlockKindSchema,
	type Load,
	type Metric,
	type Mode,
	type Performance,
	type WeightUnit,
	type WorkoutSet,
} from "@/lib/api/schemas";
import {
	formatDistance,
	formatDuration,
	formatWeight,
	round2,
} from "@/lib/units";

export type { Metric };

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

/** The largest tonnage (reps × kg over working sets) lifted in one performance. */
export function bestVolume(performances: Performance[]): number | null {
	const volumes = performances.flatMap((p) => {
		const v = measureValue("volume", "load", p.sets);
		return v === null ? [] : [v];
	});
	return volumes.length === 0 ? null : Math.max(...volumes);
}

/**
 * How a performance is measured on its exercise's page: its best working set
 * in the metric, its total working reps, or its volume.
 */
export type Measure = "best" | "reps" | "volume";

/**
 * The measures that tell something apart for a metric. Total reps only differ
 * from the volume next to a load: without one, the volume is the reps.
 */
export function measuresFor(metric: Metric): Measure[] {
	return metric === "load" ? ["best", "reps", "volume"] : ["best", "volume"];
}

/** The metric a measure's values are counted in. */
export function measureMetric(measure: Measure, metric: Metric): Metric {
	return measure === "reps" ? "reps" : metric;
}

/**
 * The value of some sets in a measure; null when there is nothing to count.
 * Warm-ups never count. The volume sums the working sets in the metric's
 * unit: reps × kg for a loaded exercise, reps, seconds or metres otherwise.
 */
export function measureValue(
	measure: Measure,
	metric: Metric,
	sets: WorkoutSet[],
): number | null {
	const working = sets.filter((s) => !s.warmup);
	switch (measure) {
		case "best": {
			const values = working.flatMap((s) => {
				const v = metricValue(metric, s);
				return v === null ? [] : [v];
			});
			return values.length === 0 ? null : Math.max(...values);
		}
		case "reps": {
			const total = working.reduce((sum, s) => sum + (s.reps ?? 0), 0);
			return total > 0 ? total : null;
		}
		case "volume": {
			const total = working.reduce(
				(sum, s) =>
					sum +
					(metric === "load"
						? (s.reps ?? 0) * (s.weightKg ?? 0)
						: (metricValue(metric, s) ?? 0)),
				0,
			);
			return total > 0 ? round2(total) : null;
		}
	}
}

/** What changed since the previous performance of the same block kind. */
export type Change =
	| { kind: "first" }
	| { kind: "same" }
	| { kind: "delta"; metric: Metric; delta: number };

export interface Measured {
	performance: Performance;
	value: number;
	change: Change;
}

/**
 * The performances that have a value in the measure, in the order given
 * (newest first, as the API lists them), each compared with the previous one
 * of its block kind: a circuit is lighter than a simple block by design, so it
 * is never compared with one. At an equal best load, the total reps decide.
 */
export function measureAll(
	measure: Measure,
	metric: Metric,
	performances: Performance[],
): Measured[] {
	const valued = performances.flatMap((performance) => {
		const value = measureValue(measure, metric, performance.sets);
		return value === null ? [] : [{ performance, value }];
	});
	const reps = (p: Performance) => measureValue("reps", metric, p.sets) ?? 0;
	return valued.map((current, i) => {
		const previous = valued
			.slice(i + 1)
			.find((o) => o.performance.blockKind === current.performance.blockKind);
		let change: Change;
		if (previous === undefined) {
			change = { kind: "first" };
		} else if (current.value !== previous.value) {
			change = {
				kind: "delta",
				metric: measureMetric(measure, metric),
				delta: round2(current.value - previous.value),
			};
		} else if (
			measure === "best" &&
			metric === "load" &&
			reps(current.performance) !== reps(previous.performance)
		) {
			change = {
				kind: "delta",
				metric: "reps",
				delta: reps(current.performance) - reps(previous.performance),
			};
		} else {
			change = { kind: "same" };
		}
		return { ...current, change };
	});
}

/**
 * The working sets that beat every value logged before them in the metric,
 * the very first one aside since it had nothing to beat. Performances come
 * newest first.
 */
export function recordSets(
	metric: Metric,
	performances: Performance[],
): Set<WorkoutSet> {
	const records = new Set<WorkoutSet>();
	let best: number | null = null;
	for (const performance of [...performances].reverse()) {
		for (const set of performance.sets) {
			const v = set.warmup ? null : metricValue(metric, set);
			if (v === null) {
				continue;
			}
			if (best !== null && v > best) {
				records.add(set);
			}
			best = best === null ? v : Math.max(best, v);
		}
	}
	return records;
}

/** The block kinds present, simple first. */
export function kindsOf(performances: Performance[]): BlockKind[] {
	const present = new Set(performances.map((p) => p.blockKind));
	return BlockKindSchema.options.filter((k) => present.has(k));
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

/** "+2,5 kg", "−15 s", "+3 reps": the sign always shown; "=" when nothing changed. */
export function formatDelta(
	metric: Metric,
	delta: number,
	unit: WeightUnit,
): string {
	if (delta === 0) {
		return "=";
	}
	return `${delta > 0 ? "+" : "−"}${formatMetric(metric, Math.abs(delta), unit)}`;
}
