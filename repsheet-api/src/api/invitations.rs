use aide::axum::{ApiRouter, routing::post_with};
use axum::{Json, extract::State, http::StatusCode};
use chrono::{DateTime, Utc};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use validator::Validate;

use crate::{
    api::{
        AppState, authenticated,
        coaching::{CoachResponse, require_manager},
        extract::{Created, ValidJson},
    },
    auth::{self, AuthUser},
    db,
    error::{AppError, AppResult, FieldError},
};

/// How long an invitation stays valid.
const INVITATION_TTL: chrono::TimeDelta = chrono::TimeDelta::days(7);

pub fn routes() -> ApiRouter<AppState> {
    ApiRouter::new()
        .api_route(
            "/v1/invitations",
            post_with(create, |op| {
                authenticated(op)
                    .tag("Coaching")
                    .id("createInvitation")
                    .summary("Invite the athlete of a profile the caller manages")
                    .description(
                        "Returns a one-time token, valid for 7 days, that turns the profile \
                         into an account at sign-up (`invitation` on `POST /v1/users`) or \
                         merges it into an existing one (`POST /v1/invitation-acceptances`). \
                         A new invitation replaces the previous one. No `Location`: an \
                         invitation is only ever named by its token, which never goes in a \
                         URL. 403 (`not-manager`) for an athlete with an account.",
                    )
                    .response::<201, Json<CreatedInvitationResponse>>()
            }),
        )
        .api_route(
            "/v1/invitation-lookups",
            post_with(look_up, |op| {
                op.tag("Coaching")
                    .id("lookUpInvitation")
                    .summary("Read an invitation, before signing up or logging in with it")
                    .description(
                        "A `POST` rather than a `GET` so the token travels in the body, out \
                         of URLs and the logs that record them. Changes nothing. 404 once \
                         the invitation is used, replaced or expired.",
                    )
            }),
        )
        .api_route(
            "/v1/invitation-acceptances",
            post_with(accept, |op| {
                authenticated(op)
                    .tag("Coaching")
                    .id("acceptInvitation")
                    .summary("Merge the invited profile into the caller's account")
                    .description(
                        "The profile's workouts and planned sessions become the caller's, \
                         its coach becomes theirs, and the profile is deleted. Returns that \
                         coach. The workouts the coach logged stay shared with them. 404 \
                         once the invitation is used, replaced or expired.",
                    )
            }),
        )
}

#[derive(Deserialize, JsonSchema, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateInvitationRequest {
    /// A profile the caller manages.
    pub athlete_id: Uuid,
}

#[derive(Deserialize, JsonSchema, Validate)]
#[serde(rename_all = "camelCase")]
pub struct InvitationLookupRequest {
    /// The token `createInvitation` returned.
    pub token: String,
}

#[derive(Deserialize, JsonSchema, Validate)]
#[serde(rename_all = "camelCase")]
pub struct CreateInvitationAcceptanceRequest {
    /// The token `createInvitation` returned.
    pub token: String,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreatedInvitationResponse {
    /// Shown once: only its digest is stored.
    pub token: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase")]
pub struct InvitationResponse {
    /// The name the coach gave the profile.
    pub athlete_name: String,
    pub coach_name: String,
    /// The workouts the profile already holds.
    pub workout_count: i64,
    pub expires_at: DateTime<Utc>,
}

async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    ValidJson(request): ValidJson<CreateInvitationRequest>,
) -> AppResult<(StatusCode, Json<CreatedInvitationResponse>)> {
    let mut conn = state.pool.acquire().await?;
    require_manager(&mut conn, &user, request.athlete_id).await?;
    let (token, digest) = auth::generate_token();
    let expires_at = Utc::now() + INVITATION_TTL;
    db::invitations::upsert(&mut *conn, request.athlete_id, &digest, expires_at).await?;
    tracing::info!(coach_id = %user.id, athlete_id = %request.athlete_id, "athlete invited");
    Ok((
        StatusCode::CREATED,
        Json(CreatedInvitationResponse { token, expires_at }),
    ))
}

async fn look_up(
    State(state): State<AppState>,
    ValidJson(request): ValidJson<InvitationLookupRequest>,
) -> AppResult<Json<InvitationResponse>> {
    let row = db::invitations::find(&state.pool, &auth::token_digest(&request.token))
        .await?
        .ok_or(AppError::NotFound)?;
    Ok(Json(InvitationResponse {
        athlete_name: row.athlete_name,
        coach_name: row.coach_name,
        workout_count: row.workout_count,
        expires_at: row.expires_at,
    }))
}

async fn accept(
    State(state): State<AppState>,
    user: AuthUser,
    ValidJson(request): ValidJson<CreateInvitationAcceptanceRequest>,
) -> AppResult<Created<CoachResponse>> {
    let mut tx = state.pool.begin().await?;
    let taken = db::invitations::take(&mut *tx, &auth::token_digest(&request.token))
        .await?
        .ok_or(AppError::NotFound)?;
    if taken.coach_id == user.id {
        return Err(AppError::OwnCoach);
    }
    db::profiles::merge(&mut tx, taken.athlete_id, taken.coach_id, user.id).await?;
    let coach = db::coaching::find_coach(&mut *tx, user.id, taken.coach_id)
        .await?
        .ok_or_else(|| anyhow::anyhow!("a merged profile's coach is not linked"))?;
    tx.commit().await?;
    tracing::info!(
        user_id = %user.id,
        athlete_id = %taken.athlete_id,
        coach_id = %taken.coach_id,
        "invitation accepted into an account"
    );
    Ok(Created {
        location: format!("/v1/users/me/coaches/{}", taken.coach_id),
        body: coach.into(),
    })
}

/// Uses up an invitation at sign-up; the field error names the request's
/// `invitation` when it is unknown, used or expired.
pub(super) async fn take_for_sign_up(
    conn: &mut sqlx::PgConnection,
    token: &str,
) -> AppResult<db::invitations::TakenInvitation> {
    db::invitations::take(&mut *conn, &auth::token_digest(token))
        .await?
        .ok_or_else(|| {
            AppError::Validation(vec![FieldError::new(
                "invitation",
                "unknown, used or expired invitation",
            )])
        })
}
