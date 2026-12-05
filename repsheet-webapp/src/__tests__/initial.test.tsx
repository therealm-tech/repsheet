import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Initial } from "@/components/ui";

describe("Initial", () => {
	it("shows the name's first letter, capitalised, out of the accessibility tree", () => {
		const { container } = render(<Initial name="élodie" variant="coach" />);
		const badge = container.firstElementChild;
		expect(badge).toHaveTextContent("É");
		expect(badge).toHaveClass("avatar", "avatar-coach");
		expect(badge).toHaveAttribute("aria-hidden", "true");
	});

	it("stays empty for an author whose account is gone", () => {
		const { container } = render(<Initial name={null} variant="avatar" />);
		expect(container.firstElementChild).toBeEmptyDOMElement();
	});
});
