use std::collections::HashMap;

use aide::axum::{ApiRouter, routing::get_with};
use axum::{Json, extract::State};
use chrono::{Days, NaiveDate, Utc};
use schemars::JsonSchema;
use serde::Serialize;
use uuid::Uuid;

use crate::{
    api::{
        AppState, authenticated,
        exercises::{EquipmentDto, ExerciseSummaryResponse, GripDto, ModeDto},
        extract::ValidQuery,
        pagination::{PageQuery, PageResponse},
        workouts::BlockKindDto,
    },
    auth::AuthUser,
    db::{self, exercises::Series},
    domain::{BlockKind, Metric},
    error::AppResult,
};

/// How far back every point is returned: past three months, whatever the
/// month lengths and the client's time zone.
const WINDOW_DAYS: u64 = 100;

pub fn routes() -> ApiRouter<AppState> {
    ApiRouter::new().api_route(
        "/v1/exercise-progressions",
        get_with(list, |op| {
            authenticated(op)
                .tag("Exercises")
                .id("listExerciseProgressions")
                .summary("List the user's progress on each exercise they performed")
                .description(
                    "One item per exercise the user performed, most recently performed \
                     first. Its points compare like with like: only the blocks done in the \
                     mode, with the equipment and the grip (or no grip) of the latest \
                     performance, in a block of the same kind (simple, superset or \
                     circuit). A point is the best working value of `metric` on one day, \
                     warm-ups left out. The points are the first one, the latest one \
                     before the last 100 days, and every one within them.",
                )
        }),
    )
}

#[derive(Clone, Copy, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
#[schemars(rename = "Metric")]
/// What a point measures: `load` the heaviest load in kilograms, `reps` the
/// most reps, `time` the longest duration in seconds, `distance` the longest
/// distance in meters.
pub enum MetricDto {
    Load,
    Reps,
    Time,
    Distance,
}

impl From<Metric> for MetricDto {
    fn from(metric: Metric) -> Self {
        match metric {
            Metric::Load => Self::Load,
            Metric::Reps => Self::Reps,
            Metric::Time => Self::Time,
            Metric::Distance => Self::Distance,
        }
    }
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionPointResponse {
    pub performed_on: NaiveDate,
    pub value: f64,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct ExerciseProgressionResponse {
    pub exercise: ExerciseSummaryResponse,
    /// The user's own labels on the exercise, in alphabetical order.
    pub labels: Vec<String>,
    /// Day of the user's latest workout that includes the exercise.
    pub last_performed_on: NaiveDate,
    /// The mode of the latest performance, which the points share.
    pub mode: ModeDto,
    /// The equipment of the latest performance, which the points share.
    pub equipment: EquipmentDto,
    /// The grip of the latest performance, which the points share; null when
    /// it recorded none, and so do the points.
    pub grip: Option<GripDto>,
    /// The kind of the latest performance's block, which the points share.
    pub block_kind: BlockKindDto,
    pub metric: MetricDto,
    /// Oldest first, at most one per day; empty when no working set of the
    /// series has a value for the metric.
    pub points: Vec<ProgressionPointResponse>,
}

async fn list(
    State(state): State<AppState>,
    user: AuthUser,
    ValidQuery(paging): ValidQuery<PageQuery>,
) -> AppResult<Json<PageResponse<ExerciseProgressionResponse>>> {
    let mut conn = state.pool.acquire().await?;
    let rows = db::exercises::list_progressions(
        &mut *conn,
        user.id,
        user.locale,
        paging.limit(),
        paging.offset(),
    )
    .await?;
    let total = db::exercises::count_progressions(&mut *conn, user.id).await?;
    let series: Vec<Series> = rows
        .iter()
        .map(|row| Series {
            exercise_id: row.exercise.id,
            mode: row.performed_mode,
            equipment: row.performed_equipment,
            grip: row.performed_grip,
            block_exercise_count: row.block_exercise_count,
            metric: Metric::of(row.performed_mode, row.exercise.load),
        })
        .collect();
    let since = Utc::now().date_naive() - Days::new(WINDOW_DAYS);
    let mut points: HashMap<Uuid, Vec<ProgressionPointResponse>> = HashMap::new();
    for point in db::exercises::progression_points(&mut *conn, user.id, &series, since).await? {
        points
            .entry(point.exercise_id)
            .or_default()
            .push(ProgressionPointResponse {
                performed_on: point.performed_on,
                value: point.value,
            });
    }
    tracing::debug!(
        exercises = rows.len(),
        total,
        %since,
        "exercise progressions listed"
    );
    let items = rows
        .into_iter()
        .zip(series)
        .map(|(row, series)| ExerciseProgressionResponse {
            points: points.remove(&row.exercise.id).unwrap_or_default(),
            labels: row.labels,
            last_performed_on: row.last_performed_on,
            mode: row.performed_mode.into(),
            equipment: row.performed_equipment.into(),
            grip: row.performed_grip.map(Into::into),
            block_kind: BlockKind::from_exercise_count(
                usize::try_from(row.block_exercise_count).unwrap_or(1),
            )
            .into(),
            metric: series.metric.into(),
            exercise: row.exercise.into(),
        })
        .collect();
    Ok(Json(paging.respond(items, total)))
}
