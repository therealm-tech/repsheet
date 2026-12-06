import { Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ExercisePicker } from "@/components/ExercisePicker";

export function ExercisesPage() {
	const { t } = useTranslation();
	const navigate = useNavigate();
	return (
		<main className="screen">
			<header className="bar">
				<Link
					to="/progress"
					className="icon-button"
					aria-label={t("progress.back")}
				>
					‹
				</Link>
				<h1 className="display page-title center grow">{t("nav.exercises")}</h1>
				<span className="icon-spacer" />
			</header>
			<ExercisePicker
				wide
				actionLabel="›"
				onSelect={(exercise) =>
					void navigate({
						to: "/exercises/$exerciseId",
						params: { exerciseId: exercise.id },
					})
				}
			/>
		</main>
	);
}
