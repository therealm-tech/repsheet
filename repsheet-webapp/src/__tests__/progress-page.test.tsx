import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExerciseProgression } from "@/lib/api/schemas";
import { ExercisesPage } from "@/pages/ExercisesPage";
import { ProgressPage } from "@/pages/ProgressPage";
import { exercise, mockApi, page, renderRoute, user } from "./helpers";

function progression(
	overrides: Omit<Partial<ExerciseProgression>, "points"> & {
		id: string;
		name: string;
		points: [string, number][];
	},
): ExerciseProgression {
	const { id, name, points, ...rest } = overrides;
	return {
		exercise: exercise({ id, name }),
		labels: [],
		lastPerformedOn: points[points.length - 1]?.[0] ?? "2026-12-01",
		mode: "reps",
		equipment: "barbell",
		grip: null,
		blockKind: "simple",
		metric: "load",
		points: points.map(([performedOn, value]) => ({ performedOn, value })),
		...rest,
	};
}

const bench = progression({
	id: "e-bench",
	name: "Développé couché",
	labels: ["Poussée"],
	points: [
		["2026-11-10", 80],
		["2026-12-03", 80],
	],
});
const squat = progression({
	id: "e-squat",
	name: "Squat",
	labels: ["Jambes"],
	points: [
		["2026-10-20", 95],
		["2026-11-20", 100],
		["2026-12-01", 102.5],
	],
});
const lunges = progression({
	id: "e-lunges",
	name: "Fentes",
	labels: ["Jambes"],
	equipment: "dumbbell",
	blockKind: "circuit",
	points: [
		["2026-11-10", 25],
		["2026-11-24", 22.5],
	],
});
const rower = progression({
	id: "e-rower",
	name: "Rameur",
	equipment: "machine",
	mode: "distance",
	metric: "distance",
	points: [
		["2026-09-01", 1500],
		["2026-10-01", 2000],
	],
});

function serve(items: ExerciseProgression[]) {
	return mockApi({
		"GET /v1/users/me": () => ({ status: 200, body: user }),
		"GET /v1/exercise-progressions": () => ({ status: 200, body: page(items) }),
	});
}

function rows(): string[] {
	const list = screen.queryByRole("list");
	return list
		? within(list)
				.getAllByRole("link")
				.map((link) => link.getAttribute("aria-label") ?? "")
		: [];
}

function counter(name: string) {
	return screen.getByRole("button", { name: new RegExp(`${name}$`) });
}

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(new Date(2026, 11, 6, 12));
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("ProgressPage", () => {
	it("lists the performed exercises with their value and their change over four weeks", async () => {
		const calls = serve([bench, squat, lunges, rower]);
		await renderRoute(ProgressPage, "/progress");

		expect(await screen.findByRole("link", { name: /^Squat/ })).toHaveAttribute(
			"href",
			"/exercises/e-squat",
		);
		expect(rows()).toEqual([
			"Développé couché : 80 kg, =",
			"Squat : 102,5 kg, +7,5 kg",
			"Fentes : 22,5 kg, −2,5 kg",
			"Rameur : 2 km, pas fait",
		]);
		expect(counter("Tous")).toHaveTextContent("4");
		expect(counter("En progrès")).toHaveTextContent("1");
		expect(counter("Stables")).toHaveTextContent("1");
		expect(counter("En baisse")).toHaveTextContent("1");
		expect(
			screen.getByText("4 exercices faits · écart sur 4 semaines"),
		).toBeInTheDocument();
		expect(
			screen.getByText("Haltères · Circuit · la semaine dernière"),
		).toBeInTheDocument();
		expect(screen.getByRole("link", { name: /^Rameur/ })).toHaveClass(
			"not-done",
		);
		expect(calls.map((c) => c.path)).toContain(
			"/v1/exercise-progressions?page=1&perPage=100",
		);
	});

	it("filters by trend, period, label and name", async () => {
		const ui = userEvent.setup();
		serve([bench, squat, lunges, rower]);
		await renderRoute(ProgressPage, "/progress");
		await screen.findByRole("link", { name: /^Squat/ });

		await ui.click(counter("En progrès"));
		expect(counter("En progrès")).toHaveAttribute("aria-pressed", "true");
		expect(rows()).toEqual(["Squat : 102,5 kg, +7,5 kg"]);

		await ui.click(screen.getByRole("radio", { name: "3 mois" }));
		expect(rows()).toEqual([
			"Squat : 102,5 kg, +7,5 kg",
			"Rameur : 2 km, +500 m",
		]);
		expect(counter("En progrès")).toHaveTextContent("2");
		expect(screen.getByText(/écart sur 3 mois$/)).toBeInTheDocument();

		await ui.click(screen.getByRole("radio", { name: "Tout" }));
		expect(rows()).toContain("Squat : 102,5 kg, +7,5 kg");

		await ui.click(counter("Tous"));
		await ui.click(screen.getByRole("button", { name: "Jambes" }));
		expect(rows()).toEqual([
			"Squat : 102,5 kg, +7,5 kg",
			"Fentes : 22,5 kg, −2,5 kg",
		]);
		expect(counter("Tous")).toHaveTextContent("2");

		await ui.type(
			screen.getByRole("searchbox", { name: "Rechercher un exercice" }),
			"fen",
		);
		expect(rows()).toEqual(["Fentes : 22,5 kg, −2,5 kg"]);

		await ui.click(screen.getByRole("button", { name: "Jambes" }));
		await ui.clear(screen.getByRole("searchbox"));
		await ui.type(screen.getByRole("searchbox"), "developpe");
		expect(rows()).toEqual(["Développé couché : 80 kg, ="]);

		await ui.type(screen.getByRole("searchbox"), "zzz");
		expect(rows()).toEqual([]);
		expect(
			screen.getByText("Aucun exercice fait ne correspond."),
		).toBeInTheDocument();
	});

	it("offers the labels the performed exercises carry", async () => {
		serve([bench, squat, lunges, rower]);
		await renderRoute(ProgressPage, "/progress");

		const labels = await screen.findByRole("group", { name: "Étiquettes" });
		expect(
			within(labels)
				.getAllByRole("button")
				.map((b) => b.textContent),
		).toEqual(["Jambes", "Poussée"]);
	});

	it("shows the latest value and a dash when a series has no point", async () => {
		serve([
			progression({
				id: "e-plank",
				name: "Planche",
				metric: "time",
				points: [],
			}),
		]);
		await renderRoute(ProgressPage, "/progress");

		expect(
			await screen.findByRole("link", { name: "Planche : —, pas fait" }),
		).toBeInTheDocument();
	});

	it("leads to the exercise catalogue", async () => {
		serve([squat]);
		await renderRoute(ProgressPage, "/progress");

		expect(
			await screen.findByRole("link", { name: "Catalogue d'exercices" }),
		).toHaveAttribute("href", "/exercises");
	});

	it("invites to log a workout when nothing was performed", async () => {
		serve([]);
		await renderRoute(ProgressPage, "/progress");

		expect(await screen.findByText("Aucun exercice fait.")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Noter une séance" }),
		).toHaveAttribute("href", "/");
		expect(screen.queryByRole("searchbox")).toBeNull();
		expect(
			screen.getByRole("link", { name: "Catalogue d'exercices" }),
		).toBeInTheDocument();
	});

	it("says when the progress cannot be loaded", async () => {
		mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/exercise-progressions": () => ({
				status: 500,
				body: { title: "Internal Server Error", status: 500 },
			}),
		});
		await renderRoute(ProgressPage, "/progress");

		expect(
			await screen.findByText("Impossible de charger la progression."),
		).toBeInTheDocument();
	});
});

describe("ExercisesPage", () => {
	it("leads back to Progression, which leads to it", async () => {
		mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/exercises": () => ({ status: 200, body: page([]) }),
			"GET /v1/exercise-labels": () => ({ status: 200, body: page([]) }),
		});
		await renderRoute(ExercisesPage, "/exercises");

		expect(
			screen.getByRole("link", { name: "Retour à la progression" }),
		).toHaveAttribute("href", "/progress");
		expect(
			screen.getByRole("heading", { name: "Exercices" }),
		).toBeInTheDocument();
	});
});
