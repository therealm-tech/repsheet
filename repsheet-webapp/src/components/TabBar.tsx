import { Link, useLocation } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AccountPanel } from "@/components/AccountPanel";
import { Logo } from "@/components/Logo";

const NAV = [
	{ to: "/", label: "nav.home", icon: "⌂", exact: true },
	{ to: "/workouts", label: "nav.history", icon: "☰", exact: false },
	{ to: "/templates", label: "nav.templates", icon: "◫", exact: false },
	{ to: "/progress", label: "nav.progress", icon: "↗", exact: false },
	{ to: "/athletes", label: "nav.athletes", icon: "◔", exact: false },
] as const;

/** Sections with no tab of their own, lighting the tab that leads to them. */
const REACHED_FROM: Partial<Record<(typeof NAV)[number]["to"], string>> = {
	"/progress": "/exercises",
};

const ACTIVE = { className: "on", "aria-current": "page" } as const;

function NavLinks() {
	const { t } = useTranslation();
	const pathname = useLocation({ select: (location) => location.pathname });
	return NAV.map((item) => {
		const section = REACHED_FROM[item.to];
		const inSection =
			section !== undefined &&
			(pathname === section || pathname.startsWith(`${section}/`));
		return (
			<Link
				key={item.to}
				to={item.to}
				activeOptions={{ exact: item.exact }}
				activeProps={ACTIVE}
				{...(inSection ? ACTIVE : {})}
			>
				<span aria-hidden="true">{item.icon}</span>
				{t(item.label)}
			</Link>
		);
	});
}

/** Bottom navigation on phones and tablets. */
export function TabBar() {
	const { t } = useTranslation();
	return (
		<nav className="tabbar" aria-label={t("nav.main")}>
			<NavLinks />
		</nav>
	);
}

/** Left navigation on wide screens; hidden by CSS below the desktop breakpoint. */
export function Sidebar() {
	const { t } = useTranslation();
	return (
		<aside className="sidebar">
			<Link to="/" className="sidebar-brand" aria-label={t("nav.brandHome")}>
				<Logo width={56} />
				<span className="display">RepSheet</span>
			</Link>
			<nav className="sidebar-nav" aria-label={t("nav.side")}>
				<NavLinks />
			</nav>
			<AccountPanel />
		</aside>
	);
}
