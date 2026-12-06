import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	BlockKind,
	Exercise,
	Performance,
	WorkoutSet,
} from "@/lib/api/schemas";
import { formatNumber } from "@/lib/units";
import { ExerciseDetailPage } from "@/pages/ExerciseDetailPage";
import {
	exercise,
	mockApi,
	page,
	performance,
	renderRoute,
	user,
} from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const squat: Exercise = exercise({ id: "squat", name: "Squat barre" });

function sets(pairs: [number | null, number][]): WorkoutSet[] {
	return pairs.map(([weightKg, reps], i) => ({
		round: i + 1,
		reps,
		weightKg,
		durationSeconds: null,
		distanceMeters: null,
		warmup: false,
	}));
}

function logged(
	performedOn: string,
	kind: BlockKind,
	pairs: [number | null, number][],
): Performance {
	return {
		...performance(sets(pairs), performedOn),
		blockExerciseId: `be-${performedOn}-${kind}`,
		blockKind: kind,
	};
}

const history = [
	logged("2026-12-03", "simple", [
		[102.5, 5],
		[102.5, 5],
		[102.5, 4],
	]),
	logged("2026-11-26", "circuit", [
		[60, 12],
		[60, 12],
	]),
	logged("2026-11-19", "simple", [
		[100, 5],
		[100, 5],
		[100, 5],
		[100, 5],
		[100, 5],
	]),
	logged("2026-11-12", "simple", [
		[100, 5],
		[100, 4],
	]),
];

async function open(ex: Exercise, items: Performance[]) {
	mockApi({
		"GET /v1/users/me": () => ({ status: 200, body: user }),
		[`GET /v1/exercises/${ex.id}`]: () => ({ status: 200, body: ex }),
		[`GET /v1/exercises/${ex.id}/performances`]: () => ({
			status: 200,
			body: page(items),
		}),
	});
	await renderRoute(
		() => <ExerciseDetailPage exerciseId={ex.id} />,
		`/exercises/${ex.id}`,
	);
	return userEvent.setup();
}

/** A number as the page shows it, its narrow no-break spaces read as the plain ones the matcher sees. */
function spaced(value: number): string {
	return formatNumber(value).replace(/\s/g, " ");
}

function rows(): HTMLElement[] {
	return within(
		screen.getByRole("region", { name: "Historique" }),
	).getAllByRole("listitem");
}

describe("exercise progress", () => {
	it("switches the chart and the grid between load, reps and volume", async () => {
		const ui = await open(squat, history);

		const chart = await screen.findByRole("region", { name: "Charge max" });
		expect(chart).toHaveTextContent("Charge max · 3 déc. · Simple");
		expect(chart).toHaveTextContent("102,5 kg");
		expect(chart).toHaveTextContent("+2,5 kg vs la précédente");
		expect(screen.getByText("plus foncé = plus lourd")).toBeInTheDocument();

		await ui.click(screen.getByRole("radio", { name: "Reps" }));
		const reps = screen.getByRole("region", { name: "Reps au total" });
		expect(reps).toHaveTextContent("14 reps");
		expect(reps).toHaveTextContent("−11 reps vs la précédente");
		expect(screen.getByText("plus foncé = plus de reps")).toBeInTheDocument();

		await ui.click(screen.getByRole("radio", { name: "Volume" }));
		const volume = screen.getByRole("region", { name: "Volume" });
		expect(volume).toHaveTextContent(`${spaced(102.5 * 14)} kg`);
		expect(volume).toHaveTextContent(
			`−${spaced(2500 - 102.5 * 14)} kg vs la précédente`,
		);
	});

	it("offers only the measures that tell something apart", async () => {
		const plank = exercise({
			id: "plank",
			name: "Gainage",
			modes: ["time"],
			defaultMode: "time",
			load: "none",
		});
		await open(plank, [
			performance(
				[
					{
						round: 1,
						reps: null,
						weightKg: null,
						durationSeconds: 60,
						distanceMeters: null,
						warmup: false,
					},
				],
				"2026-11-12",
				"time",
			),
		]);
		const measures = within(
			await screen.findByRole("group", { name: "Mesure" }),
		);
		expect(
			measures.getAllByRole("radio").map((r) => r.parentElement?.textContent),
		).toEqual(["Durée max", "Volume"]);
	});

	it("counts every rep in the volume of bodyweight reps, extra load included", async () => {
		const dips = exercise({ id: "dips", name: "Dips", load: "optional" });
		const ui = await open(dips, [
			logged("2026-11-12", "simple", [
				[10, 8],
				[null, 12],
			]),
		]);
		expect(
			await screen.findByRole("region", { name: "Reps max" }),
		).toHaveTextContent("12 reps");
		await ui.click(screen.getByRole("radio", { name: "Volume" }));
		expect(screen.getByRole("region", { name: "Volume" })).toHaveTextContent(
			"20 reps",
		);
	});

	it("compares a circuit with the previous circuit only, and filters by block kind", async () => {
		const ui = await open(squat, [
			...history,
			logged("2026-11-05", "circuit", [
				[60, 10],
				[60, 12],
			]),
		]);
		await screen.findByRole("region", { name: "Charge max" });
		const filter = within(
			screen.getByRole("group", { name: "Blocs affichés" }),
		);
		expect(filter.getAllByRole("button").map((b) => b.textContent)).toEqual([
			"Tous les blocs",
			"Simple",
			"Circuit",
		]);
		expect(
			screen.getByRole("button", {
				name: "26 nov. : 60×12, 60×12, écart +2 reps",
			}),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", {
				name: "5 nov. : 60×10, 60×12, écart 1er",
			}),
		).toBeInTheDocument();
		expect(rows()).toHaveLength(5);

		await ui.click(filter.getByRole("button", { name: "Circuit" }));
		expect(filter.getByRole("button", { name: "Circuit" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);
		expect(rows()).toHaveLength(2);
		const chart = screen.getByRole("region", { name: "Charge max" });
		expect(chart).toHaveTextContent("Charge max · 26 nov. · Circuit");
		expect(chart).toHaveTextContent("60 kg");
		expect(chart).toHaveTextContent("+2 reps vs la précédente");
	});

	it("selects a performance from its row, and still opens its workout", async () => {
		const ui = await open(squat, history);
		await screen.findByRole("region", { name: "Charge max" });
		expect(screen.getByTestId("chart-selection")).toBeInTheDocument();

		const row = screen.getByRole("button", { name: /^12 nov\. :/ });
		expect(row).toHaveAttribute("aria-pressed", "false");
		await ui.click(row);
		expect(row).toHaveAttribute("aria-pressed", "true");
		const chart = screen.getByRole("region", { name: "Charge max" });
		expect(chart).toHaveTextContent("Charge max · 12 nov. · Simple");
		expect(chart).toHaveTextContent("1er en simple");

		expect(
			screen.getByRole("link", { name: "Ouvrir la séance du 12 nov." }),
		).toHaveAttribute("href", "/workouts/w-2026-11-12");
	});

	it("rings the sets that beat the load record and shows every set of a row", async () => {
		await open(squat, history);
		await screen.findByRole("region", { name: "Charge max" });
		expect(
			screen.getByRole("button", {
				name: "19 nov. : 100×5, 100×5, 100×5, 100×5, 100×5, écart +16 reps",
			}),
		).toBeInTheDocument();
		const latest = rows()[0];
		if (!latest) {
			throw new Error("no row");
		}
		const cells = within(latest).getAllByText("102,5×5");
		expect(cells[0]).toHaveClass("record");
		expect(cells[1]).not.toHaveClass("record");
		expect(screen.getByText("record")).toBeInTheDocument();
	});
});
