import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n";
import {
	daysBetween,
	formatAgo,
	formatDay,
	formatMinutes,
	formatMonth,
	formatShortDay,
	parseDay,
	toDay,
	weekDays,
} from "@/lib/dates";

describe("calendar days west of UTC", () => {
	beforeEach(() => {
		vi.stubEnv("TZ", "America/Los_Angeles");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("formats a day without shifting it to the previous one", () => {
		// The naive parse lands on the 21st here, which is the bug being guarded.
		expect(new Date("2026-10-22").getDate()).toBe(21);
		expect(parseDay("2026-10-22").getDate()).toBe(22);
		expect(formatDay("2026-10-22")).toBe("Jeu. 22 oct.");
		expect(formatShortDay("2026-10-01")).toBe("1 oct.");
	});

	it("takes today from the local calendar, not UTC", () => {
		// 03:00 UTC on the 23rd is still the evening of the 22nd in California.
		expect(toDay(new Date("2026-10-23T03:00:00Z"))).toBe("2026-10-22");
	});

	it("highlights the week days that have a workout", () => {
		const week = weekDays(new Date(2026, 9, 22, 21, 30), [
			"2026-10-19",
			"2026-10-22",
			"2026-10-26",
		]);
		expect(week.map((d) => d.day)).toEqual([
			"2026-10-19",
			"2026-10-20",
			"2026-10-21",
			"2026-10-22",
			"2026-10-23",
			"2026-10-24",
			"2026-10-25",
		]);
		expect(week.filter((d) => d.hasWorkout).map((d) => d.label)).toEqual([
			"L",
			"J",
		]);
		expect(week.find((d) => d.isToday)?.day).toBe("2026-10-22");
	});
});

describe("formatMonth", () => {
	it("names the month, with its year outside the current one", () => {
		const now = new Date(2026, 11, 6);
		expect(formatMonth("2026-11-12", now)).toBe("Novembre");
		expect(formatMonth("2025-12-16", now)).toBe("Décembre 2025");
	});
});

describe("formatMinutes", () => {
	it("formats durations", () => {
		expect(formatMinutes(55)).toBe("55 min");
		expect(formatMinutes(60)).toBe("1 h");
		expect(formatMinutes(95)).toBe("1 h 35");
	});
});

describe("formatAgo", () => {
	// Intl separates a number from its unit with a no-break space.
	const ago = (day: string) => formatAgo(day, "2026-12-06").replace(/\s/g, " ");

	it("says how long ago a day was, in days, weeks, months then years", () => {
		expect(ago("2026-12-06")).toBe("aujourd’hui");
		expect(ago("2026-12-05")).toBe("hier");
		expect(ago("2026-12-03")).toBe("il y a 3 j");
		expect(ago("2026-11-01")).toBe("il y a 5 sem.");
		expect(ago("2026-09-01")).toBe("il y a 3 m.");
		expect(ago("2025-06-01")).toBe("l’an dernier");
	});

	it("follows the language", async () => {
		await i18n.changeLanguage("en");
		expect(ago("2026-12-03")).toBe("3 days ago");
	});

	it("counts calendar days across a daylight saving change", () => {
		expect(daysBetween("2026-10-24", "2026-10-26")).toBe(2);
		expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
	});
});
