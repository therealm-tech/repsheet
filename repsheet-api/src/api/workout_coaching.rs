use aide::axum::{
    ApiRouter,
    routing::{get_with, put_with},
};
use axum::{Json, extract::State, response::NoContent};
use chrono::NaiveDate;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use crate::{
    api::{
        AppState, authenticated,
        extract::{PathParams, ValidJson, ValidQuery},
        pagination::{PageQuery, PageResponse},
        workouts::WorkoutPath,
    },
    auth::AuthUser,
    db::{
        self,
        workout_coaching::{CoachedFilter, CoachedWorkoutRow, CoachingRow},
    },
    error::{AppError, AppResult, FieldError},
};

pub fn routes() -> ApiRouter<AppState> {
    ApiRouter::new()
        .api_route(
            "/v1/workouts/{workoutId}/coach",
            put_with(set_coach, |op| {
                authenticated(op)
                    .tag("Coaching")
                    .id("setWorkoutCoach")
                    .summary("Say which of the athlete's coaches coached a workout")
                    .description(
                        "For whoever writes the workout. The coach then reads it, blocks, \
                         sets and comments included, as if it were shared with them, and \
                         records whether they were paid for it. Another coach than before \
                         starts unpaid. 422 for a coach the athlete does not have.",
                    )
            })
            .delete_with(delete_coach, |op| {
                authenticated(op)
                    .tag("Coaching")
                    .id("deleteWorkoutCoach")
                    .summary("Make a workout one done alone")
                    .description("Its coach loses what the coaching granted, payment included.")
            }),
        )
        .api_route(
            "/v1/workouts/{workoutId}/payment",
            put_with(update_payment, |op| {
                authenticated(op)
                    .tag("Coaching")
                    .id("updateWorkoutPayment")
                    .summary("Record whether the caller was paid for a workout they coached")
                    .description(
                        "404 unless the caller coached the workout and still coaches its \
                         athlete.",
                    )
            }),
        )
        .api_route(
            "/v1/coached-workouts",
            get_with(list, |op| {
                authenticated(op)
                    .tag("Coaching")
                    .id("listCoachedWorkouts")
                    .summary("List the workouts the caller coached, newest first")
                    .description(
                        "Across the athletes the caller still coaches, or one of them with \
                         `athleteId`; only the unpaid ones with `paid=false`.",
                    )
            }),
        )
}

/// The coach of a workout, and whether they were paid for it.
#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct WorkoutCoachingResponse {
    pub coach_id: Uuid,
    pub paid: bool,
}

impl From<CoachingRow> for WorkoutCoachingResponse {
    fn from(row: CoachingRow) -> Self {
        Self {
            coach_id: row.coach_id,
            paid: row.paid,
        }
    }
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct CoachedWorkoutResponse {
    pub id: Uuid,
    pub athlete_id: Uuid,
    pub name: String,
    pub performed_on: NaiveDate,
    pub duration_minutes: Option<i32>,
    pub block_count: i64,
    pub paid: bool,
}

impl From<CoachedWorkoutRow> for CoachedWorkoutResponse {
    fn from(row: CoachedWorkoutRow) -> Self {
        Self {
            id: row.id,
            athlete_id: row.athlete_id,
            name: row.name,
            performed_on: row.performed_on,
            duration_minutes: row.duration_minutes,
            block_count: row.block_count,
            paid: row.paid,
        }
    }
}

#[derive(Deserialize, JsonSchema, Validate)]
#[serde(rename_all = "camelCase")]
pub struct SetWorkoutCoachRequest {
    /// One of the coaches of the workout's athlete.
    pub coach_id: Uuid,
}

#[derive(Deserialize, JsonSchema, Validate)]
#[serde(rename_all = "camelCase")]
pub struct UpdateWorkoutPaymentRequest {
    pub paid: bool,
}

#[derive(Deserialize, JsonSchema, Validate)]
#[serde(rename_all = "camelCase")]
pub struct ListCoachedWorkoutsQuery {
    /// One of the caller's athletes, to list only theirs.
    pub athlete_id: Option<Uuid>,
    /// `false` for the unpaid workouts, `true` for the paid ones.
    pub paid: Option<bool>,
}

/// Records that `coach_id` coached the workout of `owner_id`, after checking
/// they are one of the owner's coaches.
pub(super) async fn coach_workout(
    conn: &mut sqlx::PgConnection,
    workout_id: Uuid,
    owner_id: Uuid,
    coach_id: Uuid,
) -> AppResult<CoachingRow> {
    if !db::coaching::is_coach(&mut *conn, owner_id, coach_id).await? {
        tracing::debug!(%owner_id, %coach_id, "not a coach of the athlete");
        return Err(AppError::Validation(vec![FieldError::new(
            "coachId",
            "not a coach of the athlete",
        )]));
    }
    let row = db::workout_coaching::upsert(&mut *conn, workout_id, coach_id).await?;
    tracing::debug!(%workout_id, %coach_id, "workout coached");
    Ok(row)
}

async fn set_coach(
    State(state): State<AppState>,
    user: AuthUser,
    PathParams(path): PathParams<WorkoutPath>,
    ValidJson(request): ValidJson<SetWorkoutCoachRequest>,
) -> AppResult<Json<WorkoutCoachingResponse>> {
    let mut tx = state.pool.begin().await?;
    let workout = db::workouts::find_writable(&mut *tx, path.workout_id, user.id)
        .await?
        .ok_or(AppError::NotFound)?;
    let row = coach_workout(&mut tx, path.workout_id, workout.owner_id, request.coach_id).await?;
    tx.commit().await?;
    Ok(Json(row.into()))
}

async fn delete_coach(
    State(state): State<AppState>,
    user: AuthUser,
    PathParams(path): PathParams<WorkoutPath>,
) -> AppResult<NoContent> {
    let mut conn = state.pool.acquire().await?;
    if db::workouts::find_writable(&mut *conn, path.workout_id, user.id)
        .await?
        .is_some()
    {
        db::workout_coaching::delete(&mut *conn, path.workout_id).await?;
        tracing::debug!(workout_id = %path.workout_id, "workout no longer coached");
    }
    Ok(NoContent)
}

async fn update_payment(
    State(state): State<AppState>,
    user: AuthUser,
    PathParams(path): PathParams<WorkoutPath>,
    ValidJson(request): ValidJson<UpdateWorkoutPaymentRequest>,
) -> AppResult<Json<WorkoutCoachingResponse>> {
    let row =
        db::workout_coaching::update_paid(&state.pool, path.workout_id, user.id, request.paid)
            .await?
            .ok_or(AppError::NotFound)?;
    tracing::debug!(workout_id = %path.workout_id, paid = row.paid, "workout payment recorded");
    Ok(Json(row.into()))
}

async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    ValidQuery(query): ValidQuery<ListCoachedWorkoutsQuery>,
    ValidQuery(paging): ValidQuery<PageQuery>,
) -> AppResult<Json<PageResponse<CoachedWorkoutResponse>>> {
    let filter = CoachedFilter {
        athlete_id: query.athlete_id,
        paid: query.paid,
    };
    let mut conn = state.pool.acquire().await?;
    let rows =
        db::workout_coaching::list(&mut *conn, user.id, filter, paging.limit(), paging.offset())
            .await?;
    let total = db::workout_coaching::count(&mut *conn, user.id, filter).await?;
    Ok(Json(paging.respond(
        rows.into_iter().map(Into::into).collect(),
        total,
    )))
}
