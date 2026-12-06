import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Workout } from "@/lib/api/schemas";
import { toDay } from "@/lib/dates";
import { HomePage } from "@/pages/HomePage";
import { WorkoutPage } from "@/pages/WorkoutPage";
import {
	bodyFields,
	mockApi,
	page,
	performance,
	renderRoute,
	user,
} from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const created: Workout = {
	id: "w1",
	name: "Séance du 30 septembre 2026",
	templateId: null,
	note: null,
	performedOn: "2026-09-30",
	durationMinutes: 55,
	blocks: [],
};

describe("creating a workout", () => {
	function home() {
		return mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/workouts": () => ({ status: 200, body: page([]) }),
			"GET /v1/templates": () => ({
				status: 200,
				body: page([
					{
						id: "t1",
						name: "Push A",
						blockCount: 3,
						updatedAt: "2026-10-01T10:00:00Z",
					},
				]),
			}),
			"POST /v1/workouts": () => ({ status: 201, body: created }),
		});
	}

	it("defaults to today and accepts a past date with a duration", async () => {
		const calls = home();
		await renderRoute(HomePage, "/dashboard");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: "＋ Séance libre" }),
		);
		const form = screen.getByRole("form", { name: "Nouvelle séance" });
		const name = within(form).getByLabelText("Nom");
		const date = within(form).getByLabelText("Date");
		expect(date).toHaveValue(toDay(new Date()));

		expect(name).toHaveValue(
			`Séance du ${new Intl.DateTimeFormat("fr-FR", {
				day: "numeric",
				month: "long",
				year: "numeric",
			}).format(new Date())}`,
		);

		await ui.clear(date);
		await ui.type(date, "2026-09-30");
		expect(name).toHaveValue("Séance du 30 septembre 2026");
		await ui.type(within(form).getByLabelText("Durée (min, optionnel)"), "55");
		await ui.click(
			within(form).getByRole("button", { name: "Créer la séance" }),
		);

		await waitFor(() =>
			expect(calls.find((c) => c.method === "POST")?.body).toEqual({
				name: "Séance du 30 septembre 2026",
				performedOn: "2026-09-30",
				durationMinutes: 55,
			}),
		);
	});

	it("keeps a name the user typed when the date changes", async () => {
		const calls = home();
		await renderRoute(HomePage, "/dashboard");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: "＋ Séance libre" }),
		);
		const form = screen.getByRole("form", { name: "Nouvelle séance" });
		const name = within(form).getByLabelText("Nom");
		await ui.clear(name);
		await ui.type(name, "Jambes");
		const date = within(form).getByLabelText("Date");
		await ui.clear(date);
		await ui.type(date, "2026-09-30");
		expect(name).toHaveValue("Jambes");
		await ui.click(
			within(form).getByRole("button", { name: "Créer la séance" }),
		);

		await waitFor(() =>
			expect(calls.find((c) => c.method === "POST")?.body).toMatchObject({
				name: "Jambes",
				performedOn: "2026-09-30",
			}),
		);
	});

	it("keeps a template's name when the date changes", async () => {
		home();
		await renderRoute(HomePage, "/dashboard");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: "Depuis un modèle…" }),
		);
		await ui.click(await screen.findByText("Push A"));
		const form = screen.getByRole("form", { name: "Nouvelle séance" });
		const date = within(form).getByLabelText("Date");
		await ui.clear(date);
		await ui.type(date, "2026-09-30");
		expect(within(form).getByLabelText("Nom")).toHaveValue("Push A");
	});

	it("starts from a template, without a duration", async () => {
		const calls = home();
		await renderRoute(HomePage, "/dashboard");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: "Depuis un modèle…" }),
		);
		await ui.click(await screen.findByText("Push A"));
		const form = screen.getByRole("form", { name: "Nouvelle séance" });
		expect(within(form).getByLabelText("Nom")).toHaveValue("Push A");
		await ui.click(
			within(form).getByRole("button", { name: "Créer la séance" }),
		);

		await waitFor(() =>
			expect(calls.find((c) => c.method === "POST")?.body).toEqual({
				name: "Push A",
				performedOn: toDay(new Date()),
				templateId: "t1",
			}),
		);
	});

	it("rejects a duration out of range", async () => {
		const calls = home();
		await renderRoute(HomePage, "/dashboard");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: "＋ Séance libre" }),
		);
		await ui.type(screen.getByLabelText("Durée (min, optionnel)"), "2000");
		await ui.click(screen.getByRole("button", { name: "Créer la séance" }));

		expect(screen.getByRole("alert")).toHaveTextContent(
			"La durée va de 1 à 1440 minutes.",
		);
		expect(calls.some((c) => c.method === "POST")).toBe(false);
	});

	it("lists recent workouts with their day and duration", async () => {
		mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/workouts": () => ({
				status: 200,
				body: page([
					{
						id: "w1",
						name: "Pull B",
						templateId: null,
						performedOn: "2026-10-21",
						durationMinutes: 58,
						blockCount: 5,
					},
					{
						id: "w2",
						name: "Jambes",
						templateId: null,
						performedOn: "2026-10-19",
						durationMinutes: null,
						blockCount: 1,
					},
				]),
			}),
		});
		await renderRoute(HomePage, "/dashboard");

		expect(
			await screen.findByText("Mer. 21 oct. · 5 blocs · 58 min"),
		).toBeInTheDocument();
		expect(screen.getByText("Lun. 19 oct. · 1 bloc")).toBeInTheDocument();
		expect(screen.queryByText(/en cours/i)).not.toBeInTheDocument();
	});
});

describe("WorkoutPage", () => {
	const workout: Workout = {
		id: "w1",
		name: "Push A",
		templateId: null,
		note: "Bonne énergie",
		performedOn: "2026-10-22",
		durationMinutes: 55,
		blocks: [
			{
				id: "b1",
				position: 1,
				kind: "simple",
				templateBlockId: null,
				restSeconds: null,
				exercises: [
					{
						id: "be1",
						exercise: {
							id: "bench",
							name: "Développé couché",
							modes: ["reps"],
							defaultMode: "reps",
							load: "required",
							equipment: ["barbell"],
							defaultEquipment: "barbell",
							grips: [],
							defaultGrip: null,
							unilateral: false,
						},
						mode: "reps",
						equipment: "barbell",
						comments: [],
						grip: null,
						sets: [1, 2].map((round) => ({
							round,
							reps: 8,
							weightKg: 62.5,
							durationSeconds: null,
							distanceMeters: null,
							warmup: false,
						})),
					},
				],
			},
		],
	};

	function api() {
		return mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/workouts/w1": () => ({ status: 200, body: workout }),
			"GET /v1/exercises/bench/performances": () => ({
				status: 200,
				body: page([
					performance(
						[
							{
								round: 1,
								reps: 8,
								weightKg: 60,
								durationSeconds: null,
								distanceMeters: null,
								warmup: false,
							},
						],
						"2026-10-15",
					),
				]),
			}),
			"PUT /v1/workouts/w1": (call) => ({
				status: 200,
				body: { ...workout, ...bodyFields(call.body) },
			}),
		});
	}

	it("shows the day and duration, with no live timer", async () => {
		const calls = api();
		await renderRoute(() => <WorkoutPage workoutId="w1" />, "/workouts/w1");

		const header = await screen.findByRole("button", {
			name: /Modifier la séance Push A/,
		});
		expect(header).toHaveTextContent("Jeu. 22 oct. · 55 min");
		expect(screen.getByText("Bonne énergie")).toBeInTheDocument();
		expect(screen.queryByRole("timer")).not.toBeInTheDocument();
		expect(screen.queryByText(/Terminer|Reprendre/)).not.toBeInTheDocument();

		expect(await screen.findByText("↑ +520 kg vs 15 oct.")).toBeInTheDocument();
		expect(calls.find((c) => c.path.includes("/performances"))?.path).toContain(
			"beforeWorkoutId=w1",
		);
	});

	it("edits name, date, duration and note from the header", async () => {
		const calls = api();
		await renderRoute(() => <WorkoutPage workoutId="w1" />, "/workouts/w1");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: /Modifier la séance Push A/ }),
		);
		const form = screen.getByRole("form", { name: "Modifier la séance" });
		const date = within(form).getByLabelText("Date");
		expect(date).toHaveValue("2026-10-22");
		await ui.clear(date);
		await ui.type(date, "2026-10-20");
		await ui.clear(within(form).getByLabelText("Durée (min, optionnel)"));
		await ui.clear(within(form).getByLabelText("Note"));
		await ui.click(within(form).getByRole("button", { name: "Enregistrer" }));

		await waitFor(() =>
			expect(calls.find((c) => c.method === "PUT")?.body).toEqual({
				name: "Push A",
				note: null,
				performedOn: "2026-10-20",
				durationMinutes: null,
			}),
		);
		await waitFor(() =>
			expect(screen.queryByRole("form")).not.toBeInTheDocument(),
		);
	});
});

describe("comparing a block with last time", () => {
	type Exercise = Workout["blocks"][number]["exercises"][number];
	type Set = Exercise["sets"][number];

	function set(fields: Partial<Set>): Set {
		return {
			round: 1,
			reps: null,
			weightKg: null,
			durationSeconds: null,
			distanceMeters: null,
			warmup: false,
			...fields,
		};
	}

	async function compare(
		exercise: Partial<Exercise["exercise"]>,
		mode: Exercise["mode"],
		sets: Set[],
		before: Set[],
	) {
		const entry: Exercise = {
			id: "be1",
			exercise: {
				id: "ex",
				name: "Exercice",
				modes: [mode],
				defaultMode: mode,
				load: "none",
				equipment: ["bodyweight"],
				defaultEquipment: "bodyweight",
				grips: [],
				defaultGrip: null,
				unilateral: false,
				...exercise,
			},
			mode,
			equipment: "bodyweight",
			grip: null,
			comments: [],
			sets,
		};
		const workout: Workout = {
			...created,
			blocks: [
				{
					id: "b1",
					position: 1,
					kind: "simple",
					templateBlockId: null,
					restSeconds: null,
					exercises: [entry],
				},
			],
		};
		mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/workouts/w1": () => ({ status: 200, body: workout }),
			"GET /v1/exercises/ex/performances": () => ({
				status: 200,
				body: page([performance(before, "2026-09-23")]),
			}),
		});
		await renderRoute(() => <WorkoutPage workoutId="w1" />, "/workouts/w1");
	}

	it("counts the reps of both sides of a unilateral bodyweight exercise", async () => {
		await compare(
			{ unilateral: true },
			"reps",
			[set({ reps: 5 }), set({ round: 2, reps: 5 })],
			[set({ reps: 6 }), set({ round: 2, reps: 6 })],
		);

		expect(
			await screen.findByText("↓ −4 reps vs 23 sept."),
		).toBeInTheDocument();
	});

	it("adds the time of every working set", async () => {
		await compare(
			{ load: "optional" },
			"time",
			[set({ durationSeconds: 60 }), set({ round: 2, durationSeconds: 45 })],
			[set({ durationSeconds: 45 }), set({ round: 2, durationSeconds: 45 })],
		);

		expect(await screen.findByText("↑ +15 s vs 23 sept.")).toBeInTheDocument();
	});
});
