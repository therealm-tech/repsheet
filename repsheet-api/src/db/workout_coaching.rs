use chrono::NaiveDate;
use sqlx::{FromRow, PgExecutor};
use uuid::Uuid;

#[derive(FromRow)]
pub struct CoachingRow {
    pub coach_id: Uuid,
    pub paid: bool,
}

/// A workout as the coach who coached it lists it.
#[derive(FromRow)]
pub struct CoachedWorkoutRow {
    pub id: Uuid,
    pub athlete_id: Uuid,
    pub name: String,
    pub performed_on: NaiveDate,
    pub duration_minutes: Option<i32>,
    pub block_count: i64,
    pub paid: bool,
}

/// Which coached workouts to list: an athlete's, paid or not.
#[derive(Clone, Copy)]
pub struct CoachedFilter {
    pub athlete_id: Option<Uuid>,
    pub paid: Option<bool>,
}

/// The workout's coaching as `viewer_id` may see it: they write the workout,
/// or they are its coach.
pub async fn find_visible(
    exec: impl PgExecutor<'_>,
    workout_id: Uuid,
    viewer_id: Uuid,
) -> sqlx::Result<Option<CoachingRow>> {
    sqlx::query_as(include_str!(
        "../../queries/workout_coaching/find_visible.sql"
    ))
    .bind(workout_id)
    .bind(viewer_id)
    .fetch_optional(exec)
    .await
}

/// Records that `coach_id` coached the workout; replacing another coach
/// starts unpaid.
pub async fn upsert(
    exec: impl PgExecutor<'_>,
    workout_id: Uuid,
    coach_id: Uuid,
) -> sqlx::Result<CoachingRow> {
    sqlx::query_as(include_str!("../../queries/workout_coaching/upsert.sql"))
        .bind(workout_id)
        .bind(coach_id)
        .fetch_one(exec)
        .await
}

pub async fn delete(exec: impl PgExecutor<'_>, workout_id: Uuid) -> sqlx::Result<()> {
    sqlx::query(include_str!("../../queries/workout_coaching/delete.sql"))
        .bind(workout_id)
        .execute(exec)
        .await?;
    Ok(())
}

/// Removes `coach_id` from every workout of `athlete_id` they coached.
pub async fn delete_for_coach(
    exec: impl PgExecutor<'_>,
    athlete_id: Uuid,
    coach_id: Uuid,
) -> sqlx::Result<()> {
    sqlx::query(include_str!(
        "../../queries/workout_coaching/delete_for_coach.sql"
    ))
    .bind(athlete_id)
    .bind(coach_id)
    .execute(exec)
    .await?;
    Ok(())
}

/// Sets whether `coach_id` was paid for the workout; `None` when they did not
/// coach it or no longer coach its athlete.
pub async fn update_paid(
    exec: impl PgExecutor<'_>,
    workout_id: Uuid,
    coach_id: Uuid,
    paid: bool,
) -> sqlx::Result<Option<CoachingRow>> {
    sqlx::query_as(include_str!(
        "../../queries/workout_coaching/update_paid.sql"
    ))
    .bind(workout_id)
    .bind(coach_id)
    .bind(paid)
    .fetch_optional(exec)
    .await
}

/// The workouts `coach_id` coached for the athletes they still coach, newest
/// first.
pub async fn list(
    exec: impl PgExecutor<'_>,
    coach_id: Uuid,
    filter: CoachedFilter,
    limit: i64,
    offset: i64,
) -> sqlx::Result<Vec<CoachedWorkoutRow>> {
    sqlx::query_as(include_str!("../../queries/workout_coaching/list.sql"))
        .bind(coach_id)
        .bind(filter.athlete_id)
        .bind(filter.paid)
        .bind(limit)
        .bind(offset)
        .fetch_all(exec)
        .await
}

pub async fn count(
    exec: impl PgExecutor<'_>,
    coach_id: Uuid,
    filter: CoachedFilter,
) -> sqlx::Result<i64> {
    sqlx::query_scalar(include_str!("../../queries/workout_coaching/count.sql"))
        .bind(coach_id)
        .bind(filter.athlete_id)
        .bind(filter.paid)
        .fetch_one(exec)
        .await
}
