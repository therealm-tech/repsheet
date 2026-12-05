use aide::OperationInput;
use anyhow::anyhow;
use argon2::{Algorithm, Argon2, Params, PasswordHash, PasswordHasher, PasswordVerifier, Version};
use axum::{
    extract::FromRequestParts,
    http::{header::AUTHORIZATION, request::Parts},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::{
    api::AppState,
    db,
    domain::{Locale, Role},
    error::{AppError, AppResult},
};

/// Argon2 is deliberately slow: it runs on the blocking pool so that a login
/// does not stall the async workers.
pub async fn hash_password(password: String) -> AppResult<String> {
    tokio::task::spawn_blocking(move || {
        let hash: PasswordHash = Argon2::default()
            .hash_password(password.as_bytes())
            .map_err(|e| anyhow!("failed to hash a password: {e}"))?;
        Ok(hash.to_string())
    })
    .await
    .map_err(|e| anyhow!("password hashing task failed: {e}"))?
}

pub enum Verification {
    Mismatch,
    /// `rehash` replaces a stored hash made with outdated settings.
    Match {
        rehash: Option<String>,
    },
}

/// Rehashes on a match while the plaintext is at hand, so that raised
/// settings reach existing accounts.
pub async fn verify_password(password: String, hash: String) -> AppResult<Verification> {
    tokio::task::spawn_blocking(move || {
        let argon2 = Argon2::default();
        let Ok(hash) = PasswordHash::new(&hash) else {
            return Ok(Verification::Mismatch);
        };
        if argon2.verify_password(password.as_bytes(), &hash).is_err() {
            return Ok(Verification::Mismatch);
        }
        let rehash = if needs_rehash(&hash) {
            let hash = argon2
                .hash_password(password.as_bytes())
                .map_err(|e| anyhow!("failed to rehash a password: {e}"))?;
            Some(hash.to_string())
        } else {
            None
        };
        Ok(Verification::Match { rehash })
    })
    .await
    .map_err(|e| anyhow!("password verification task failed: {e}"))?
}

/// Whether `hash` was made with other settings than `Argon2::default()`.
fn needs_rehash(hash: &PasswordHash) -> bool {
    let current = Params::default();
    let Ok(params) = Params::try_from(hash) else {
        return true;
    };
    hash.algorithm != Algorithm::default().ident()
        || hash.version != Some(Version::default().into())
        || params.m_cost() != current.m_cost()
        || params.t_cost() != current.t_cost()
        || params.p_cost() != current.p_cost()
}

/// A fresh bearer token and the digest stored in its place.
pub fn generate_token() -> (String, Vec<u8>) {
    let bytes: [u8; 32] = rand::random();
    let token = URL_SAFE_NO_PAD.encode(bytes);
    let digest = token_digest(&token);
    (token, digest)
}

/// Tokens are 256 random bits, so a fast unsalted digest is enough to keep a
/// database leak from handing out usable tokens.
pub fn token_digest(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

/// The authenticated caller, resolved from the `Authorization: Bearer` header.
pub struct AuthUser {
    pub id: Uuid,
    pub role: Role,
    pub locale: Locale,
    pub token_digest: Vec<u8>,
}

impl AuthUser {
    pub fn is_super_admin(&self) -> bool {
        self.role == Role::SuperAdmin
    }

    pub fn require_super_admin(&self) -> AppResult<()> {
        if self.is_super_admin() {
            Ok(())
        } else {
            tracing::debug!(user_id = %self.id, "rejected a super admin action");
            Err(AppError::Forbidden)
        }
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> AppResult<Self> {
        let token = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.strip_prefix("Bearer "))
            .ok_or(AppError::Unauthorized)?;
        let digest = token_digest(token);
        let user = db::tokens::find_user(&state.pool, &digest)
            .await?
            .ok_or_else(|| {
                tracing::debug!("rejected an unknown or expired token");
                AppError::Unauthorized
            })?;
        Ok(Self {
            id: user.id,
            role: user.role,
            locale: user.locale,
            token_digest: digest,
        })
    }
}

/// Documented per operation with `security_requirement`, not as a parameter.
impl OperationInput for AuthUser {}

#[cfg(test)]
mod tests {
    use super::*;

    fn hash_with(algorithm: Algorithm, version: Version, m: u32, t: u32, p: u32) -> String {
        let params = Params::new(m, t, p, None).unwrap();
        Argon2::new(algorithm, version, params)
            .hash_password(b"correct horse")
            .unwrap()
            .to_string()
    }

    #[tokio::test]
    async fn a_hashed_password_verifies() {
        let hash = hash_password("correct horse".into()).await.unwrap();
        assert!(matches!(
            verify_password("correct horse".into(), hash.clone())
                .await
                .unwrap(),
            Verification::Match { rehash: None }
        ));
        assert!(matches!(
            verify_password("battery staple".into(), hash)
                .await
                .unwrap(),
            Verification::Mismatch
        ));
        assert!(matches!(
            verify_password("correct horse".into(), "not a hash".into())
                .await
                .unwrap(),
            Verification::Mismatch
        ));
    }

    #[tokio::test]
    async fn an_outdated_hash_is_rehashed_on_a_match_only() {
        let outdated = hash_with(Algorithm::Argon2id, Version::V0x13, 8192, 1, 1);
        assert!(matches!(
            verify_password("battery staple".into(), outdated.clone())
                .await
                .unwrap(),
            Verification::Mismatch
        ));
        let Verification::Match {
            rehash: Some(rehash),
        } = verify_password("correct horse".into(), outdated)
            .await
            .unwrap()
        else {
            panic!("an outdated hash gets a replacement");
        };
        assert!(!needs_rehash(&PasswordHash::new(&rehash).unwrap()));
    }

    #[test]
    fn needs_rehash_compares_every_setting() {
        let default = Params::default();
        let (m, t, p) = (default.m_cost(), default.t_cost(), default.p_cost());
        let current = hash_with(Algorithm::Argon2id, Version::V0x13, m, t, p);
        assert!(!needs_rehash(&PasswordHash::new(&current).unwrap()));
        for outdated in [
            hash_with(Algorithm::Argon2i, Version::V0x13, m, t, p),
            hash_with(Algorithm::Argon2id, Version::V0x10, m, t, p),
            hash_with(Algorithm::Argon2id, Version::V0x13, m / 2, t, p),
            hash_with(Algorithm::Argon2id, Version::V0x13, m, t - 1, p),
            hash_with(Algorithm::Argon2id, Version::V0x13, m, t, p + 1),
        ] {
            assert!(
                needs_rehash(&PasswordHash::new(&outdated).unwrap()),
                "{outdated}"
            );
        }
    }

    #[test]
    fn tokens_are_unique_and_digested() {
        let (first, digest) = generate_token();
        let (second, _) = generate_token();
        assert_ne!(first, second);
        assert_eq!(digest, token_digest(&first));
        assert_eq!(first.len(), 43);
    }
}
