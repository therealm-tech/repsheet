use std::{ffi::OsStr, net::SocketAddr};

use clap::{
    Arg, Args, Parser, Subcommand, ValueEnum,
    builder::{StringValueParser, TypedValueParser},
    error::ErrorKind,
};
use validator::ValidateEmail;

#[derive(Parser)]
#[command(version, about = "RepSheet HTTP API")]
pub struct Cli {
    #[command(subcommand)]
    pub command: Command,

    /// `tracing` filter directive (e.g. `info`, `repsheet_api=debug,sqlx=warn`)
    ///
    /// Syntax: <https://docs.rs/tracing-subscriber/latest/tracing_subscriber/filter/struct.EnvFilter.html#directives>
    #[arg(long, env = "LOG_FILTER", default_value = "info", global = true)]
    pub log_filter: String,

    /// Log output format
    #[arg(long, env = "LOG_FORMAT", value_enum, default_value_t = LogFormat::Text, global = true)]
    pub log_format: LogFormat,
}

#[derive(Clone, Copy, ValueEnum)]
pub enum LogFormat {
    Text,
    Json,
}

#[derive(Subcommand)]
pub enum Command {
    /// Apply the database migrations and serve the HTTP API
    Serve(ServeArgs),
    /// Probe the health endpoint of a server running on this host; exits
    /// non-zero when it does not answer 200
    Healthcheck(HealthcheckArgs),
}

#[derive(Args)]
pub struct ServeArgs {
    /// Address the HTTP server listens on
    #[arg(long, env = "BIND_ADDR", default_value_t = default_bind_addr())]
    pub bind_addr: SocketAddr,

    /// PostgreSQL connection string
    #[arg(long, env = "DATABASE_URL")]
    pub database_url: String,

    /// Maximum number of connections in the database pool
    #[arg(long, env = "DB_MAX_CONNECTIONS", default_value_t = 10)]
    pub db_max_connections: u32,

    /// Lifetime of an access token, in days
    #[arg(long, env = "TOKEN_TTL_DAYS", default_value_t = 30)]
    pub token_ttl_days: u16,

    /// Email of the super admin account, created or updated on start-up
    #[arg(long, env = "SUPER_ADMIN_EMAIL", value_parser = email)]
    pub super_admin_email: String,

    /// Password of the super admin account (at least 8 characters), applied
    /// on every start-up
    #[arg(long, env = "SUPER_ADMIN_PASSWORD", hide_env_values = true, value_parser = PasswordParser)]
    pub super_admin_password: String,
}

#[derive(Args)]
pub struct HealthcheckArgs {
    /// Address the server listens on; the probe connects to its port on
    /// 127.0.0.1
    #[arg(long, env = "BIND_ADDR", default_value_t = default_bind_addr())]
    pub bind_addr: SocketAddr,
}

fn default_bind_addr() -> SocketAddr {
    SocketAddr::from(([0, 0, 0, 0], 3000))
}

fn email(value: &str) -> Result<String, String> {
    let email = value.trim();
    if email.validate_email() {
        Ok(email.to_owned())
    } else {
        Err("not a valid email address".to_owned())
    }
}

const MIN_PASSWORD_LENGTH: usize = 8;

/// clap's own validation error quotes the rejected value, which would print
/// the password to the logs.
#[derive(Clone)]
struct PasswordParser;

impl TypedValueParser for PasswordParser {
    type Value = String;

    fn parse_ref(
        &self,
        cmd: &clap::Command,
        arg: Option<&Arg>,
        value: &OsStr,
    ) -> Result<String, clap::Error> {
        let password = StringValueParser::new().parse_ref(cmd, arg, value)?;
        if password.chars().count() >= MIN_PASSWORD_LENGTH {
            return Ok(password);
        }
        let arg = arg.map_or_else(|| "the password".to_owned(), |arg| format!("'{arg}'"));
        Err(clap::Error::raw(
            ErrorKind::ValueValidation,
            format!(
                "invalid value for {arg}: must be at least {MIN_PASSWORD_LENGTH} characters long\n"
            ),
        )
        .with_cmd(cmd))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn serve(email: &str, password: &str) -> Result<ServeArgs, clap::Error> {
        let cli = Cli::try_parse_from([
            "repsheet-api",
            "serve",
            "--database-url",
            "postgres://localhost/repsheet",
            "--super-admin-email",
            email,
            "--super-admin-password",
            password,
        ])?;
        match cli.command {
            Command::Serve(args) => Ok(args),
            Command::Healthcheck(_) => unreachable!("parsed `serve`"),
        }
    }

    #[test]
    fn trims_the_super_admin_email() {
        let args = serve(" admin@example.com ", "long enough").unwrap();
        assert_eq!(args.super_admin_email, "admin@example.com");
        assert_eq!(args.super_admin_password, "long enough");
    }

    #[test]
    fn rejects_an_invalid_super_admin_email() {
        let error = serve("not an email", "long enough").err().unwrap();
        assert_eq!(error.kind(), ErrorKind::ValueValidation);
    }

    #[test]
    fn rejects_a_short_password_without_printing_it() {
        let error = serve("admin@example.com", "hunter2").err().unwrap();
        assert_eq!(error.kind(), ErrorKind::ValueValidation);
        let message = error.to_string();
        assert!(message.contains("at least 8 characters"), "{message}");
        assert!(!message.contains("hunter2"), "{message}");
    }

    #[test]
    fn counts_password_characters_not_bytes() {
        assert!(serve("admin@example.com", "éééééééé").is_ok());
        assert!(serve("admin@example.com", "ééééééé").is_err());
    }
}
