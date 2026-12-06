import { useQuery } from "@tanstack/react-query";
import {
	createBrowserHistory,
	createRootRoute,
	createRoute,
	createRouter,
	Outlet,
	type RouterHistory,
	redirect,
	useLocation,
} from "@tanstack/react-router";
import { z } from "zod";
import { api, keys } from "@/lib/api/endpoints";
import { tokenStore } from "@/lib/auth";
import { APP_SCROLLER } from "@/lib/scroll";
import { AccountsPage } from "@/pages/AccountsPage";
import { AppLayout } from "@/pages/AppLayout";
import { AthletePage } from "@/pages/AthletePage";
import { AthletesPage } from "@/pages/AthletesPage";
import { CoachingPage } from "@/pages/CoachingPage";
import { ExerciseDetailPage } from "@/pages/ExerciseDetailPage";
import { ExercisesPage } from "@/pages/ExercisesPage";
import { HistoryPage } from "@/pages/HistoryPage";
import { HomePage } from "@/pages/HomePage";
import { InvitePage } from "@/pages/InvitePage";
import { LoginPage } from "@/pages/LoginPage";
import { PlannedSessionPage } from "@/pages/PlannedSessionPage";
import { ProgressPage } from "@/pages/ProgressPage";
import { SharedWorkoutPage } from "@/pages/SharedWorkoutPage";
import { TemplateEditorPage } from "@/pages/TemplateEditorPage";
import { TemplatesPage } from "@/pages/TemplatesPage";
import { UnpaidPage } from "@/pages/UnpaidPage";
import { WorkoutPage } from "@/pages/WorkoutPage";

const rootRoute = createRootRoute({ component: Outlet });

const loginRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/login",
	beforeLoad: () => {
		if (tokenStore.get()) {
			throw redirect({ to: "/" });
		}
	},
	component: LoginPage,
});

const inviteRoute = createRoute({
	getParentRoute: () => rootRoute,
	path: "/invite",
	component: function InviteRouteView() {
		// The token rides in the fragment, which the browser never sends to a server.
		const token = useLocation({ select: (location) => location.hash });
		return <InvitePage key={token} token={token} />;
	},
});

const appRoute = createRoute({
	getParentRoute: () => rootRoute,
	id: "app",
	beforeLoad: () => {
		if (!tokenStore.get()) {
			throw redirect({ to: "/login" });
		}
	},
	component: AppLayout,
});

const homeRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/",
	component: HomePage,
});

const historyRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/workouts",
	component: HistoryPage,
});

const workoutRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/workouts/$workoutId",
	component: function WorkoutRouteView() {
		const { workoutId } = workoutRoute.useParams();
		return <WorkoutPage key={workoutId} workoutId={workoutId} />;
	},
});

const progressRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/progress",
	component: ProgressPage,
});

const exercisesRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/exercises",
	component: ExercisesPage,
});

const exerciseRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/exercises/$exerciseId",
	component: function ExerciseRouteView() {
		const { exerciseId } = exerciseRoute.useParams();
		return <ExerciseDetailPage exerciseId={exerciseId} />;
	},
});

const accountsRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/admin/accounts",
	component: AccountsPage,
});

const templatesRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/templates",
	component: TemplatesPage,
});

const NewTemplateSearchSchema = z.object({
	fromWorkout: z.string().optional(),
});

const newTemplateRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/templates/new",
	validateSearch: (search) => NewTemplateSearchSchema.parse(search),
	component: function NewTemplateRouteView() {
		const { fromWorkout } = newTemplateRoute.useSearch();
		return fromWorkout ? (
			<TemplateEditorPage key={fromWorkout} fromWorkout={fromWorkout} />
		) : (
			<TemplateEditorPage key="new" />
		);
	},
});

const templateRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/templates/$templateId",
	component: function TemplateRouteView() {
		const { templateId } = templateRoute.useParams();
		return <TemplateEditorPage key={templateId} templateId={templateId} />;
	},
});

const coachingRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/coaching",
	component: CoachingPage,
});

const athletesRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/athletes",
	component: AthletesPage,
});

const UnpaidSearchSchema = z.object({
	athleteId: z.string().optional(),
});

const unpaidRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/athletes/unpaid",
	validateSearch: (search) => UnpaidSearchSchema.parse(search),
	component: function UnpaidRouteView() {
		const { athleteId } = unpaidRoute.useSearch();
		return <UnpaidPage key={athleteId ?? "all"} athleteId={athleteId} />;
	},
});

const athleteRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/athletes/$athleteId",
	component: function AthleteRouteView() {
		const { athleteId } = athleteRoute.useParams();
		return <AthletePage key={athleteId} athleteId={athleteId} />;
	},
});

const plannedSessionRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/athletes/$athleteId/sessions/$sessionId",
	component: function PlannedSessionRouteView() {
		const { athleteId, sessionId } = plannedSessionRoute.useParams();
		return (
			<PlannedSessionPage
				key={sessionId}
				athleteId={athleteId}
				sessionId={sessionId}
			/>
		);
	},
});

/** A workout of one of the caller's athletes: logged for them when the caller manages their profile, edited when it is coached by the caller, read-only otherwise. */
const athleteWorkoutRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/athletes/$athleteId/workouts/$workoutId",
	component: function AthleteWorkoutRouteView() {
		const { athleteId, workoutId } = athleteWorkoutRoute.useParams();
		const athlete = useQuery({
			queryKey: keys.athlete(athleteId),
			queryFn: () => api.athlete(athleteId),
		});
		return athlete.data?.managed ? (
			<WorkoutPage
				key={workoutId}
				workoutId={workoutId}
				athlete={athlete.data}
			/>
		) : (
			<SharedWorkoutPage
				key={workoutId}
				athleteId={athleteId}
				workoutId={workoutId}
			/>
		);
	},
});

/** Athletes used to live under the profile's coaching page; old links still land. */
const legacyAthleteRoute = createRoute({
	getParentRoute: () => appRoute,
	path: "/coaching/athletes/$",
	beforeLoad: ({ params }) => {
		throw redirect({ href: `/athletes/${params._splat ?? ""}`, replace: true });
	},
});

export const routeTree = rootRoute.addChildren([
	loginRoute,
	inviteRoute,
	appRoute.addChildren([
		homeRoute,
		historyRoute,
		workoutRoute,
		progressRoute,
		exercisesRoute,
		exerciseRoute,
		templatesRoute,
		newTemplateRoute,
		templateRoute,
		accountsRoute,
		coachingRoute,
		legacyAthleteRoute,
		athletesRoute,
		unpaidRoute,
		athleteRoute,
		plannedSessionRoute,
		athleteWorkoutRoute,
	]),
]);

export function createAppRouter(
	history: RouterHistory = createBrowserHistory(),
) {
	return createRouter({
		routeTree,
		history,
		scrollRestoration: true,
		scrollToTopSelectors: [APP_SCROLLER],
	});
}

export const router = createAppRouter();

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}
