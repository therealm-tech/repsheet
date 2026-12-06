import { describe, expect, it } from "vitest";
import type { WorkoutSet } from "@/lib/api/schemas";
import {
	bestSet,
	bestVolume,
	formatDelta,
	metricFor,
	progression,
	volume,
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

describe("progression", () => {
	it("keeps the best working weight per performance, oldest first", () => {
		expect(progression("load", history)).toEqual([
			{ date: "2026-10-14", value: 57.5 },
			{ date: "2026-10-22", value: 62.5 },
		]);
	});

	it("tracks duration for timed exercises", () => {
		const timed = [
			performance([
				set(1, { durationSeconds: 40 }),
				set(2, { durationSeconds: 45 }),
			]),
		];
		expect(progression("time", timed).map((p) => p.value)).toEqual([45]);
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
		expect(bestVolume(history, false)).toBe(2 * 8 * 57.5);
		expect(bestVolume([], false)).toBeNull();
	});

	it("counts both sides of a unilateral exercise in the best tonnage", () => {
		expect(bestVolume(history, true)).toBe(2 * 2 * 8 * 57.5);
	});
});

describe("volume", () => {
	it("adds reps × kg over the working sets of a loaded exercise", () => {
		expect(
			volume("load", false, [
				set(1, { reps: 10, weightKg: 40, warmup: true }),
				set(2, { reps: 8, weightKg: 60 }),
				set(3, { reps: 6, weightKg: 62.5 }),
			]),
		).toBe(8 * 60 + 6 * 62.5);
	});

	it("counts both sides of a unilateral exercise", () => {
		expect(volume("load", true, [set(1, { reps: 8, weightKg: 20 })])).toBe(320);
		expect(volume("time", true, [set(1, { durationSeconds: 30 })])).toBe(60);
	});

	it("adds the reps of a bodyweight exercise", () => {
		expect(
			volume("reps", false, [set(1, { reps: 12 }), set(2, { reps: 10 })]),
		).toBe(22);
	});

	it("leaves bodyweight reps with an extra load or an assistance uncounted", () => {
		expect(
			volume("reps", false, [
				set(1, { reps: 12 }),
				set(2, { reps: 8, weightKg: 10 }),
			]),
		).toBeNull();
		expect(volume("reps", false, [set(1, { reps: 8, weightKg: -20 })])).toBe(
			null,
		);
	});

	it("adds the time or the distance, whatever the load", () => {
		expect(
			volume("time", false, [
				set(1, { durationSeconds: 45, weightKg: 10 }),
				set(2, { durationSeconds: 40 }),
			]),
		).toBe(85);
		expect(
			volume("distance", false, [
				set(1, { distanceMeters: 40, weightKg: 24 }),
				set(2, { distanceMeters: 40, weightKg: 24 }),
			]),
		).toBe(80);
	});

	it("has nothing to count without working sets", () => {
		expect(
			volume("load", false, [set(1, { reps: 5, weightKg: 40, warmup: true })]),
		).toBeNull();
		expect(volume("reps", false, [])).toBeNull();
	});
});

describe("formatDelta", () => {
	it("always shows the sign and the unit", () => {
		expect(formatDelta("load", 520, "kg")).toBe("+520 kg");
		expect(formatDelta("reps", -3, "kg")).toBe("−3 reps");
		expect(formatDelta("time", 15, "kg")).toBe("+15 s");
	});
});
