import { afterEach, assert, describe, expect, it, vi } from "vitest";
import { ApiError, UnexpectedResponseError } from "@/lib/api/client";
import { allExerciseProgressions, api } from "@/lib/api/endpoints";
import { tokenStore } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { exercise, mockApi, page, user } from "./helpers";

afterEach(() => {
	vi.unstubAllGlobals();
	tokenStore.clear();
});

describe("api client", () => {
	it("logs a request the network rejects, then rethrows", async () => {
		const offline = new TypeError("Failed to fetch");
		vi.stubGlobal("fetch", vi.fn().mockRejectedValue(offline));
		const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});

		await expect(api.me()).rejects.toBe(offline);
		expect(warn).toHaveBeenCalledWith("api.network_error", {
			method: "GET",
			url: "/api/v1/users/me",
			error: "TypeError: Failed to fetch",
		});
		warn.mockRestore();
	});

	it("sends the bearer token and parses the response", async () => {
		tokenStore.set({
			token: "secret-token",
			expiresAt: "2099-01-01T00:00:00Z",
		});
		const calls = mockApi({
			"GET /v1/users/me": () => ({ status: 200, body: user }),
		});
		await expect(api.me()).resolves.toEqual(user);
		expect(calls[0]?.headers.Authorization).toBe("Bearer secret-token");
	});

	it("does not send a token to the login endpoint", async () => {
		tokenStore.set({ token: "old", expiresAt: "2099-01-01T00:00:00Z" });
		const calls = mockApi({
			"POST /v1/tokens": () => ({
				status: 201,
				body: { token: "t", expiresAt: "2099-01-01T00:00:00Z" },
			}),
		});
		await api.login({ email: "a@b.c", password: "password" });
		expect(calls[0]?.headers.Authorization).toBeUndefined();
	});

	it("encodes query parameters and skips empty ones", async () => {
		const calls = mockApi({
			"GET /v1/exercises": () => ({
				status: 200,
				body: page([exercise({ id: "e1", name: "Squat" })]),
			}),
		});
		const result = await api.exercises({ q: "squat", perPage: 50 });
		expect(result.items[0]?.name).toBe("Squat");
		expect(calls[0]?.path).toBe("/v1/exercises?q=squat&perPage=50");
	});

	it("turns a problem document into an ApiError with field errors", async () => {
		mockApi({
			"POST /v1/users": () => ({
				status: 422,
				body: {
					type: "about:blank",
					title: "Unprocessable Entity",
					status: 422,
					detail: "La requête est invalide.",
					errors: [{ field: "password", message: "8 caractères minimum." }],
				},
			}),
		});
		const error = await api
			.register({
				name: "G",
				email: "g@example.com",
				password: "short",
				weightUnit: "kg",
				locale: "fr",
			})
			.catch((e: unknown) => e);
		assert(error instanceof ApiError);
		expect(error.status).toBe(422);
		expect(error.fieldError("password")).toBe("8 caractères minimum.");
	});

	it("logs out on a 401", async () => {
		tokenStore.set({ token: "expired", expiresAt: "2099-01-01T00:00:00Z" });
		mockApi({
			"GET /v1/users/me": () => ({
				status: 401,
				body: { title: "Unauthorized", status: 401 },
			}),
		});
		await expect(api.me()).rejects.toBeInstanceOf(ApiError);
		expect(tokenStore.get()).toBeNull();
	});

	it("rejects a body that does not match the contract", async () => {
		mockApi({ "GET /v1/users/me": () => ({ status: 200, body: { id: 1 } }) });
		await expect(api.me()).rejects.toBeInstanceOf(UnexpectedResponseError);
	});

	it("resolves empty responses", async () => {
		mockApi({ "DELETE /v1/workouts/w1": () => ({ status: 204 }) });
		await expect(api.deleteWorkout("w1")).resolves.toBeUndefined();
	});
});

describe("token storage", () => {
	it("ignores an expired or malformed stored token", () => {
		localStorage.setItem(
			"repsheet.token",
			JSON.stringify({ token: "t", expiresAt: "2000-01-01T00:00:00Z" }),
		);
		tokenStore.reload();
		expect(tokenStore.get()).toBeNull();
		localStorage.setItem("repsheet.token", "{not json");
		tokenStore.reload();
		expect(tokenStore.get()).toBeNull();
	});
});

describe("exercise progressions", () => {
	const squat = {
		exercise: exercise({ id: "e1", name: "Squat" }),
		labels: ["Jambes"],
		lastPerformedOn: "2026-12-01",
		mode: "reps",
		equipment: "barbell",
		grip: null,
		blockKind: "simple",
		metric: "load",
		points: [{ performedOn: "2026-12-01", value: 102.5 }],
	};

	it("reads every page, a hundred exercises at a time", async () => {
		const calls = mockApi({
			"GET /v1/exercise-progressions": (call) => ({
				status: 200,
				body: {
					items: [{ ...squat, exercise: { ...squat.exercise, id: call.path } }],
					page: call.path.includes("page=2") ? 2 : 1,
					perPage: 100,
					total: 101,
				},
			}),
		});

		const items = await allExerciseProgressions();
		expect(items.map((item) => item.metric)).toEqual(["load", "load"]);
		expect(calls.map((call) => call.path)).toEqual([
			"/v1/exercise-progressions?page=1&perPage=100",
			"/v1/exercise-progressions?page=2&perPage=100",
		]);
	});

	it("rejects a progression measured in an unknown metric", async () => {
		mockApi({
			"GET /v1/exercise-progressions": () => ({
				status: 200,
				body: page([{ ...squat, metric: "speed" }]),
			}),
		});
		await expect(api.exerciseProgressions()).rejects.toBeInstanceOf(
			UnexpectedResponseError,
		);
	});
});
