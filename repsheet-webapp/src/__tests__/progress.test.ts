import { describe, expect, it } from "vitest";
import type { ProgressionPoint } from "@/lib/api/schemas";
import {
	countTrends,
	fold,
	formatMetricDelta,
	formatMetricValue,
	periodStart,
	progressOver,
	sparkline,
} from "@/lib/progress";

const TODAY = "2026-12-06";

function points(...entries: [string, number][]): ProgressionPoint[] {
	return entries.map(([performedOn, value]) => ({ performedOn, value }));
}

describe("periodStart", () => {
	it("goes back four weeks, three calendar months, or not at all", () => {
		expect(periodStart("weeks4", TODAY)).toBe("2026-11-08");
		expect(periodStart("months3", TODAY)).toBe("2026-09-06");
		expect(periodStart("months3", "2026-03-15")).toBe("2025-12-15");
		expect(periodStart("all", TODAY)).toBeNull();
	});
});

describe("progressOver", () => {
	const squat = points(
		["2026-08-01", 90],
		["2026-10-20", 95],
		["2026-11-20", 100],
		["2026-12-01", 102.5],
	);

	it("starts a period from the latest point before it", () => {
		expect(progressOver(squat, "weeks4", TODAY)).toEqual({
			trend: "up",
			current: 102.5,
			delta: 7.5,
			points: squat.slice(1),
		});
	});

	it("measures the whole history from the first point", () => {
		const all = progressOver(squat, "all", TODAY);
		expect(all.delta).toBe(12.5);
		expect(all.points).toEqual(squat);
	});

	it("starts from the period's own first point when nothing comes before", () => {
		const recent = points(["2026-11-20", 60], ["2026-12-01", 57.5]);
		expect(progressOver(recent, "months3", TODAY)).toMatchObject({
			trend: "down",
			delta: -2.5,
			points: recent,
		});
	});

	it("is flat when the value has not moved, including a single point", () => {
		expect(
			progressOver(
				points(["2026-11-01", 50], ["2026-12-01", 50]),
				"weeks4",
				TODAY,
			),
		).toMatchObject({ trend: "flat", delta: 0 });
		expect(
			progressOver(points(["2026-12-01", 50]), "weeks4", TODAY),
		).toMatchObject({ trend: "flat", delta: 0, current: 50 });
	});

	it("ignores floating-point noise", () => {
		expect(
			progressOver(
				points(["2026-11-01", 0.1 + 0.2], ["2026-12-01", 0.3]),
				"weeks4",
				TODAY,
			).trend,
		).toBe("flat");
	});

	it("says not done when the period holds no point, keeping the latest value", () => {
		const rower = points(["2026-09-01", 1500], ["2026-10-30", 2000]);
		expect(progressOver(rower, "weeks4", TODAY)).toEqual({
			trend: "none",
			current: 2000,
			delta: null,
			points: rower,
		});
		expect(progressOver(rower, "months3", TODAY).trend).toBe("up");
	});

	it("has nothing to say without points", () => {
		expect(progressOver([], "all", TODAY)).toEqual({
			trend: "none",
			current: null,
			delta: null,
			points: [],
		});
	});
});

describe("countTrends", () => {
	it("counts every exercise in all, and those done in the period by trend", () => {
		expect(countTrends(["up", "up", "flat", "down", "none"])).toEqual({
			all: 5,
			up: 2,
			flat: 1,
			down: 1,
		});
	});
});

describe("metric formats", () => {
	it("formats values in the user's unit", () => {
		expect(formatMetricValue("load", 102.5, "kg")).toBe("102,5 kg");
		expect(formatMetricValue("load", 100, "lb")).toBe("220,5 lb");
		expect(formatMetricValue("reps", 12, "kg")).toBe("12 reps");
		expect(formatMetricValue("time", 90, "kg")).toBe("1 min 30");
		expect(formatMetricValue("distance", 2000, "kg")).toBe("2 km");
	});

	it("signs deltas and writes no change as =", () => {
		expect(formatMetricDelta("load", 2.5, "kg")).toBe("+2,5 kg");
		expect(formatMetricDelta("load", -2.5, "kg")).toBe("−2,5 kg");
		expect(formatMetricDelta("reps", 3, "kg")).toBe("+3 reps");
		expect(formatMetricDelta("time", 15, "kg")).toBe("+15 s");
		expect(formatMetricDelta("distance", 0, "kg")).toBe("=");
	});
});

describe("fold", () => {
	it("ignores case and accents", () => {
		expect(fold("Développé Couché")).toBe("developpe couche");
	});
});

describe("sparkline", () => {
	it("spreads the values over the box, highest at the top", () => {
		expect(sparkline([1, 3, 2], 64, 28, 3)).toEqual({
			path: "M3,25L32,3L61,14",
			end: { x: 61, y: 14 },
		});
	});

	it("draws a flat or single value mid-height, at the right edge", () => {
		expect(sparkline([5], 64, 28, 3)).toEqual({
			path: "M61,14",
			end: { x: 61, y: 14 },
		});
		expect(sparkline([5, 5], 64, 28, 3)?.path).toBe("M3,14L61,14");
		expect(sparkline([], 64, 28, 3)).toBeNull();
	});
});
