use anyhow::Context;
use sqlx::PgPool;

use crate::{auth, db};

/// Creates the super admin account named by the configuration, or restores
/// its password and role if it exists.
///
/// # Errors
///
/// Fails when the database cannot be written.
pub async fn ensure_super_admin(
    pool: &PgPool,
    email: &str,
    password: String,
) -> anyhow::Result<()> {
    let hash = auth::hash_password(password).await?;
    let id = db::users::upsert_super_admin(pool, email, &hash)
        .await
        .context("failed to upsert the super admin")?;
    tracing::info!(user_id = %id, "super admin account ready");
    Ok(())
}
