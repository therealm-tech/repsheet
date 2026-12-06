import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
	Athlete,
	CoachedWorkout,
	LinkedAccount,
	Workout,
} from "@/lib/api/schemas";
import { AthletePage } from "@/pages/AthletePage";
import { AthletesPage } from "@/pages/AthletesPage";
import { HomePage } from "@/pages/HomePage";
import { SharedWorkoutPage } from "@/pages/SharedWorkoutPage";
import { UnpaidPage } from "@/pages/UnpaidPage";
import { WorkoutPage } from "@/pages/WorkoutPage";
import { bodyFields, mockApi, page, renderRoute, user } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const lea: LinkedAccount = {
	id: "c1",
	name: "Léa",
	email: "lea@example.com",
	linkedAt: "2026-11-01T10:00:00Z",
};

const marc: LinkedAccount = {
	id: "c2",
	name: "Marc",
	email: "marc@example.com",
	linkedAt: "2026-11-02T10:00:00Z",
};

const camille: Athlete = {
	id: "a1",
	name: "Camille",
	email: "camille@example.com",
	managed: false,
	weightUnit: "kg",
	linkedAt: "2026-11-03T10:00:00Z",
	unpaidWorkoutCount: 2,
};

const hugo: Athlete = {
	...camille,
	id: "a2",
	name: "Hugo",
	email: "hugo@example.com",
	unpaidWorkoutCount: 1,
};

const coached: Workout = {
	id: "w1",
	name: "Haut du corps",
	templateId: null,
	note: null,
	performedOn: "2026-12-03",
	durationMinutes: 60,
	coaching: { coachId: lea.id, paid: false },
	editable: true,
	blocks: [],
};

function unpaid(overrides: Partial<CoachedWorkout>): CoachedWorkout {
	return {
		id: "w1",
		athleteId: camille.id,
		name: "Haut du corps",
		performedOn: "2026-12-03",
		durationMinutes: 60,
		blockCount: 4,
		paid: false,
		...overrides,
	};
}

describe("an athlete naming their coach", () => {
	it("sends the coach chosen for a new session", async () => {
		const calls = mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/workouts": () => ({ status: 200, body: page([]) }),
			"GET /v1/planned-sessions": () => ({ status: 200, body: page([]) }),
			"GET /v1/users/me/coaches": () => ({
				status: 200,
				body: page([lea, marc]),
			}),
			"POST /v1/workouts": () => ({ status: 201, body: coached }),
		});
		await renderRoute(HomePage, "/dashboard");
		const ui = userEvent.setup();

		await ui.click(
			await screen.findByRole("button", { name: "＋ Séance libre" }),
		);
		const form = screen.getByRole("form", { name: "Nouvelle séance" });
		const picker = await within(form).findByRole("group", {
			name: "Coachée par",
		});
		expect(within(picker).getByLabelText("Personne")).toBeChecked();
		await ui.click(within(picker).getByLabelText("Léa"));
		expect(
			within(form).getByText("Léa pourra la lire et noter si elle est payée."),
		).toBeVisible();
		await ui.click(
			within(form).getByRole("button", { name: "Créer la séance" }),
		);

		await waitFor(() =>
			expect(
				bodyFields(calls.find((c) => c.method === "POST")?.body).coachId,
			).toBe(lea.id),
		);
	});

	it("shows who coached a session and whether it is paid, and takes the coach off", async () => {
		let workout = coached;
		const calls = mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/users/me/coaches": () => ({ status: 200, body: page([lea]) }),
			"GET /v1/workouts/w1": () => ({ status: 200, body: workout }),
			"PUT /v1/workouts/w1": () => ({ status: 200, body: workout }),
			"DELETE /v1/workouts/w1/coach": () => {
				workout = { ...workout, coaching: null };
				return { status: 204 };
			},
		});
		await renderRoute(() => <WorkoutPage workoutId="w1" />, "/workouts/w1");
		const ui = userEvent.setup();

		expect(await screen.findByText("Coachée par Léa")).toBeVisible();
		expect(screen.getByText("À payer")).toBeVisible();

		await ui.click(screen.getByRole("button", { name: "Modifier la séance" }));
		const form = screen.getByRole("form", { name: "Modifier la séance" });
		await ui.click(within(form).getByLabelText("Personne"));
		await ui.click(within(form).getByRole("button", { name: "Enregistrer" }));

		await waitFor(() =>
			expect(
				calls.some(
					(c) => c.method === "DELETE" && c.path === "/v1/workouts/w1/coach",
				),
			).toBe(true),
		);
		await waitFor(() =>
			expect(screen.queryByText("Coachée par Léa")).not.toBeInTheDocument(),
		);
		expect(bodyFields(calls.find((c) => c.method === "PUT")?.body)).toEqual({
			name: "Haut du corps",
			note: null,
			performedOn: "2026-12-03",
			durationMinutes: 60,
		});
	});
});

describe("a coach recording payments", () => {
	it("switches a session they coached to paid", async () => {
		const calls = mockApi({
			"GET /v1/users/me": () => ({
				status: 200,
				body: { ...user, id: lea.id, name: lea.name },
			}),
			"GET /v1/users/me/athletes/a1": () => ({ status: 200, body: camille }),
			"GET /v1/workouts/w1": () => ({ status: 200, body: coached }),
			"PUT /v1/workouts/w1/payment": () => ({
				status: 200,
				body: { coachId: lea.id, paid: true },
			}),
		});
		await renderRoute(
			() => <SharedWorkoutPage athleteId="a1" workoutId="w1" />,
			"/athletes/a1/workouts/w1",
		);
		const ui = userEvent.setup();

		const toggle = await screen.findByRole("switch", { name: /Séance payée/ });
		expect(toggle).not.toBeChecked();
		await ui.click(toggle);

		await waitFor(() => expect(toggle).toBeChecked());
		expect(bodyFields(calls.find((c) => c.method === "PUT")?.body)).toEqual({
			paid: true,
		});
		expect(
			screen.getByText("Camille ne te doit rien pour cette séance"),
		).toBeVisible();
	});

	it("leaves no switch on a session another coach coached", async () => {
		mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
			"GET /v1/users/me/athletes/a1": () => ({ status: 200, body: camille }),
			"GET /v1/workouts/w1": () => ({
				status: 200,
				body: { ...coached, coaching: null, editable: false },
			}),
		});
		await renderRoute(
			() => <SharedWorkoutPage athleteId="a1" workoutId="w1" />,
			"/athletes/a1/workouts/w1",
		);

		expect(await screen.findByText("Haut du corps")).toBeVisible();
		expect(screen.queryByRole("switch")).not.toBeInTheDocument();
	});

	it("counts what each athlete owes on the athletes page", async () => {
		mockApi({
			"GET /v1/users/me/athletes": () => ({
				status: 200,
				body: page([camille, hugo]),
			}),
			"GET /v1/planned-sessions": () => ({ status: 200, body: page([]) }),
		});
		await renderRoute(AthletesPage, "/athletes");

		expect(
			await screen.findByRole("link", { name: /3 séances impayées/ }),
		).toHaveAttribute("href", "/athletes/unpaid");
		expect(screen.getByText("2 séances à payer")).toBeVisible();
		expect(screen.getByText("1 séance à payer")).toBeVisible();
	});

	it("tags an athlete's sessions paid, unpaid or shared", async () => {
		mockApi({
			"GET /v1/users/me/athletes/a1": () => ({ status: 200, body: camille }),
			"GET /v1/planned-sessions": () => ({ status: 200, body: page([]) }),
			"GET /v1/workouts": () => ({
				status: 200,
				body: page([
					{ ...coached, blockCount: 4 },
					{
						...coached,
						id: "w2",
						name: "Bas du corps",
						coaching: { coachId: lea.id, paid: true },
						blockCount: 3,
					},
					{
						...coached,
						id: "w3",
						name: "Course",
						coaching: null,
						blockCount: 1,
					},
				]),
			}),
		});
		await renderRoute(() => <AthletePage athleteId="a1" />, "/athletes/a1");

		const section = await screen.findByRole("region", {
			name: "Coachées ou partagées",
		});
		const rows = await within(section).findAllByRole("link");
		expect(rows.map((row) => row.textContent)).toEqual([
			"2 à payer ›",
			expect.stringContaining("À payer"),
			expect.stringContaining("✓ Payée"),
			expect.stringContaining("Partagée"),
		]);
	});
});

describe("the unpaid sessions", () => {
	it("filters by athlete, marks one paid and undoes it", async () => {
		let paid = new Set<string>();
		const calls = mockApi({
			"GET /v1/users/me/athletes": () => ({
				status: 200,
				body: page([camille, hugo]),
			}),
			"GET /v1/coached-workouts": () => ({
				status: 200,
				body: page(
					[
						unpaid({ id: "w1" }),
						unpaid({ id: "w2", athleteId: hugo.id, name: "Jambes" }),
						unpaid({
							id: "w3",
							name: "Bas du corps",
							performedOn: "2026-11-26",
						}),
					].filter((w) => !paid.has(w.id)),
				),
			}),
			"PUT /v1/workouts/w3/payment": (call) => {
				const value = bodyFields(call.body).paid === true;
				paid = value ? new Set([...paid, "w3"]) : new Set();
				return { status: 200, body: { coachId: lea.id, paid: value } };
			},
		});
		await renderRoute(() => <UnpaidPage />, "/athletes/unpaid");
		const ui = userEvent.setup();

		expect(await screen.findByText("Jambes")).toBeVisible();
		await ui.click(screen.getByRole("button", { name: "Camille · 2" }));
		expect(screen.queryByText("Jambes")).not.toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Camille · 2" })).toHaveAttribute(
			"aria-pressed",
			"true",
		);

		await ui.click(
			screen.getByRole("button", { name: /^Marquer payée : Bas du corps/ }),
		);
		await waitFor(() =>
			expect(screen.queryByText("Bas du corps")).not.toBeInTheDocument(),
		);
		const status = screen.getByRole("status");
		expect(status).toHaveTextContent("Bas du corps du");
		await ui.click(within(status).getByRole("button", { name: "Annuler" }));

		expect(await screen.findByText("Bas du corps")).toBeVisible();
		expect(
			calls
				.filter((c) => c.method === "PUT")
				.map((c) => bodyFields(c.body).paid),
		).toEqual([true, false]);
	});

	it("says when everything is settled", async () => {
		mockApi({
			"GET /v1/users/me/athletes": () => ({ status: 200, body: page([]) }),
			"GET /v1/coached-workouts": () => ({ status: 200, body: page([]) }),
		});
		await renderRoute(() => <UnpaidPage />, "/athletes/unpaid");

		expect(await screen.findByText("Tout est réglé.")).toBeVisible();
	});
});
