import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Loading } from "@/components/ui";
import { HistoryPage } from "@/pages/HistoryPage";
import { mockApi, page, renderRoute } from "./helpers";

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("Loading", () => {
	it("is a status that screen readers announce", () => {
		render(<Loading />);
		expect(screen.getByRole("status")).toHaveTextContent("Chargement…");
	});
});

describe("HistoryPage", () => {
	it("offers to log a session when nothing is logged", async () => {
		mockApi({ "GET /v1/workouts": () => ({ status: 200, body: page([]) }) });
		const ui = userEvent.setup();
		await renderRoute(HistoryPage, "/history");

		expect(
			await screen.findByText("Aucune séance enregistrée."),
		).toBeInTheDocument();
		expect(screen.queryByText("0 séance")).not.toBeInTheDocument();

		await ui.click(screen.getByRole("link", { name: "Noter une séance" }));
		expect(await screen.findByText("Accueil chargé")).toBeInTheDocument();
	});
});
