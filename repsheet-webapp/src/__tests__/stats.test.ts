import { describe, expect, it } from "vitest";
import type { BlockKind, Performance, WorkoutSet } from "@/lib/api/schemas";
import {
	bestSet,
	bestVolume,
	formatDelta,
	formatMetric,
	kindsOf,
	measureAll,
	measuresFor,
	measureValue,
	metricFor,
	recordSets,
} from "@/lib/stats";
import { performance } from "./helpers";

function set(round: number, fields: Partial<WorkoutSet>): WorkoutSet {
	return {
		round,
		reps: null,
		weightKg: null,
		durationSeconds: null,
		distanceMeters: null,
		warmup: false,
		...fields,
	};
}

const history = [
	performance(
		[
			set(1, { reps: 10, weightKg: 80, warmup: true }),
			set(2, { reps: 6, weightKg: 62.5 }),
			set(3, { reps: 8, weightKg: 60 }),
		],
		"2026-10-22",
	),
	performance(
		[set(1, { reps: 8, weightKg: 57.5 }), set(2, { reps: 8, weightKg: 57.5 })],
		"2026-10-14",
	),
];

/** A squat logged in a block of `kind`, one set per [kg, reps]. */
function squat(
	performedOn: string,
	kind: BlockKind,
	sets: [number, number][],
): Performance {
	return {
		...performance(
			sets.map(([weightKg, reps], i) => set(i + 1, { weightKg, reps })),
			performedOn,
		),
		blockExerciseId: `be-${performedOn}-${kind}`,
		blockKind: kind,
	};
}

describe("measureValue", () => {
	const sets = [
		set(1, { reps: 10, weightKg: 80, warmup: true }),
		set(2, { reps: 6, weightKg: 62.5 }),
		set(3, { reps: 8, weightKg: 60 }),
	];

	it("takes the best working set, the total working reps or the volume", () => {
		expect(measureValue("best", "load", sets)).toBe(62.5);
		expect(measureValue("reps", "load", sets)).toBe(14);
		expect(measureValue("volume", "load", sets)).toBe(6 * 62.5 + 8 * 60);
	});

	it("tracks duration for timed exercises", () => {
		const timed = [
			set(1, { durationSeconds: 40 }),
			set(2, { durationSeconds: 45 }),
		];
		expect(measureValue("best", "time", timed)).toBe(45);
		expect(measureValue("volume", "time", timed)).toBe(85);
	});

	it("has nothing to measure without working sets", () => {
		const warmup = [set(1, { reps: 10, weightKg: 40, warmup: true })];
		expect(measureValue("best", "load", warmup)).toBeNull();
		expect(measureValue("reps", "load", warmup)).toBeNull();
		expect(measureValue("volume", "load", warmup)).toBeNull();
	});
});

describe("measuresFor", () => {
	it("offers total reps only next to a load, where they differ from the volume", () => {
		expect(measuresFor("load")).toEqual(["best", "reps", "volume"]);
		expect(measuresFor("reps")).toEqual(["best", "volume"]);
		expect(measuresFor("time")).toEqual(["best", "volume"]);
	});
});

describe("measureAll", () => {
	const squats = [
		squat("2026-12-03", "simple", [
			[102.5, 5],
			[102.5, 5],
			[102.5, 4],
		]),
		squat("2026-11-26", "circuit", [
			[60, 12],
			[60, 12],
		]),
		squat("2026-11-19", "simple", [
			[100, 5],
			[100, 5],
			[100, 5],
		]),
		squat("2026-11-12", "simple", [
			[100, 5],
			[100, 4],
			[100, 4],
		]),
		squat("2026-11-05", "circuit", [
			[60, 10],
			[60, 12],
		]),
	];

	it("compares each performance with the previous one of its block kind", () => {
		const measured = measureAll("best", "load", squats);
		expect(measured.map((m) => [m.value, m.change])).toEqual([
			[102.5, { kind: "delta", metric: "load", delta: 2.5 }],
			[60, { kind: "delta", metric: "reps", delta: 2 }],
			[100, { kind: "delta", metric: "reps", delta: 2 }],
			[100, { kind: "first" }],
			[60, { kind: "first" }],
		]);
	});

	it("says when nothing changed", () => {
		const twice = [
			squat("2026-11-19", "simple", [[100, 5]]),
			squat("2026-11-12", "simple", [[100, 5]]),
		];
		expect(measureAll("best", "load", twice)[0]?.change).toEqual({
			kind: "same",
		});
		expect(measureAll("volume", "load", twice)[0]?.change).toEqual({
			kind: "same",
		});
	});

	it("compares total reps and volume in their own unit, at an equal load too", () => {
		expect(measureAll("reps", "load", squats)[0]?.change).toEqual({
			kind: "delta",
			metric: "reps",
			delta: -1,
		});
		expect(measureAll("volume", "load", squats)[0]?.change).toEqual({
			kind: "delta",
			metric: "load",
			delta: 102.5 * 14 - 1500,
		});
	});

	it("leaves out the performances with nothing to measure", () => {
		const squatsAndWarmup = [
			performance(
				[set(1, { reps: 8, weightKg: 60, warmup: true })],
				"2026-11-19",
			),
			performance([set(1, { reps: 5, weightKg: 100 })], "2026-11-12"),
		];
		const measured = measureAll("best", "load", squatsAndWarmup);
		expect(measured.map((m) => m.performance.performedOn)).toEqual([
			"2026-11-12",
		]);
	});
});

describe("recordSets", () => {
	it("marks the working sets that beat every earlier one, the first one aside", () => {
		const squats = [
			squat("2026-11-19", "simple", [
				[102.5, 5],
				[102.5, 5],
			]),
			squat("2026-11-12", "circuit", [[60, 12]]),
			squat("2026-11-05", "simple", [
				[95, 5],
				[100, 5],
				[97.5, 5],
			]),
		];
		const records = recordSets("load", squats);
		const marked = squats.flatMap((p) =>
			p.sets.filter((s) => records.has(s)).map((s) => [p.performedOn, s.round]),
		);
		expect(marked).toEqual([
			["2026-11-19", 1],
			["2026-11-05", 2],
		]);
	});
});

describe("kindsOf", () => {
	it("lists the block kinds present, simple first", () => {
		expect(
			kindsOf([
				squat("2026-11-19", "circuit", [[60, 12]]),
				squat("2026-11-12", "simple", [[100, 5]]),
			]),
		).toEqual(["simple", "circuit"]);
	});
});

describe("metricFor", () => {
	it("tracks the load of weighted reps and the count otherwise", () => {
		expect(metricFor("reps", "required")).toBe("load");
		expect(metricFor("reps", "optional")).toBe("reps");
		expect(metricFor("reps", "none")).toBe("reps");
		expect(metricFor("time", "required")).toBe("time");
		expect(metricFor("distance", "none")).toBe("distance");
	});
});

describe("records", () => {
	it("ignores warm-ups for the best set", () => {
		expect(bestSet("load", history)).toMatchObject({
			reps: 6,
			weightKg: 62.5,
		});
	});

	it("breaks weight ties with reps", () => {
		const tie = [
			performance([
				set(1, { reps: 5, weightKg: 60 }),
				set(2, { reps: 7, weightKg: 60 }),
			]),
		];
		expect(bestSet("load", tie)?.reps).toBe(7);
	});

	it("computes the best tonnage without warm-ups", () => {
		expect(bestVolume(history)).toBe(2 * 8 * 57.5);
		expect(bestVolume([])).toBeNull();
	});
});

describe("volume", () => {
	it("adds reps × kg over the working sets of a loaded exercise", () => {
		expect(
			measureValue("volume", "load", [
				set(1, { reps: 10, weightKg: 40, warmup: true }),
				set(2, { reps: 8, weightKg: 60 }),
				set(3, { reps: 6, weightKg: 62.5 }),
			]),
		).toBe(8 * 60 + 6 * 62.5);
	});

	it("adds the reps of a bodyweight exercise, whatever extra load or assistance", () => {
		expect(
			measureValue("volume", "reps", [
				set(1, { reps: 12 }),
				set(2, { reps: 8, weightKg: 10 }),
				set(3, { reps: 6, weightKg: -20 }),
			]),
		).toBe(26);
	});

	it("adds the time or the distance, whatever the load", () => {
		expect(
			measureValue("volume", "time", [
				set(1, { durationSeconds: 45, weightKg: 10 }),
				set(2, { durationSeconds: 40 }),
			]),
		).toBe(85);
		expect(
			measureValue("volume", "distance", [
				set(1, { distanceMeters: 40, weightKg: 24 }),
				set(2, { distanceMeters: 40, weightKg: 24 }),
			]),
		).toBe(80);
	});

	it("has nothing to count without working sets", () => {
		expect(measureValue("volume", "reps", [])).toBeNull();
	});
});

describe("metric formats", () => {
	it("formats values in the user's unit", () => {
		expect(formatMetric("load", 102.5, "kg")).toBe("102,5 kg");
		expect(formatMetric("load", 100, "lb")).toBe("220,5 lb");
		expect(formatMetric("reps", 12, "kg")).toBe("12 reps");
		expect(formatMetric("time", 90, "kg")).toBe("1 min 30");
		expect(formatMetric("distance", 2000, "kg")).toBe("2 km");
	});

	it("signs deltas and writes no change as =", () => {
		expect(formatDelta("load", 520, "kg")).toBe("+520 kg");
		expect(formatDelta("load", -2.5, "kg")).toBe("−2,5 kg");
		expect(formatDelta("reps", -3, "kg")).toBe("−3 reps");
		expect(formatDelta("time", 15, "kg")).toBe("+15 s");
		expect(formatDelta("distance", 0, "kg")).toBe("=");
	});
});
