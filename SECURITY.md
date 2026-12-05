# Security policy

## Reporting a vulnerability

Report it through GitHub's
[private vulnerability reporting](https://github.com/therealm-tech/repsheet/security/advisories/new):
only you and the maintainers see the report.

Never open a public issue, pull request or discussion about a vulnerability: it would be disclosed
before it is fixed.

A useful report holds:

- the affected version of the application or of the chart;
- the steps to reproduce;
- the impact as you see it.

## Supported versions

Fixes ship in a new release. Only the latest release of the application and the latest release of
the Helm chart are supported.

## Scope

In scope:

- the HTTP API: authentication and tokens, access to another account's data, injection, input
  handling;
- the webapp and its nginx configuration;
- the published `repsheet-api` and `repsheet-webapp` images;
- the defaults of the Helm chart.

Out of scope:

- a vulnerability in a dependency that is already public: report it upstream;
- an attack that needs an already compromised host, cluster, database or account;
- scanner output with no path to exploitation;
- the credentials of the local stack in [docker-compose.yaml](docker-compose.yaml) and
  [.cargo/config.toml](.cargo/config.toml), which are meant for development only.

## What happens next

A report gets a first response within 14 days; the rest is handled on a best-effort basis.

1. The maintainers acknowledge the report.
2. They assess it.
3. A fix is prepared in the advisory's private fork.
4. The fix is released.
5. The advisory is published, with a CVE requested through GitHub when the impact warrants one, and
   you are credited unless you prefer otherwise.
