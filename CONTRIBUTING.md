# Contributing

Bug reports and feature requests go to the
[issue tracker](https://github.com/therealm-tech/repsheet/issues); a vulnerability is reported
privately, as [SECURITY.md](SECURITY.md) describes. Pull requests are welcome: install the hooks,
keep `pre-commit` and the tests green, and update the docs in the same pull request as the code.

## Development setup

The repository holds two projects: the Rust API in [repsheet-api/](repsheet-api/) and the React
webapp in [repsheet-webapp/](repsheet-webapp/), plus the Helm chart that deploys them in
[charts/repsheet/](charts/repsheet/). See [README.md](README.md#getting-started) for running the
whole stack with Docker.

[mise](https://mise.jdx.dev) installs every tool at the version pinned in [mise.toml](mise.toml):
the Rust toolchain, Node.js, [Task](https://taskfile.dev), pre-commit, and the binaries the hooks,
the tests and the release script call. Install mise from its
[getting-started page](https://mise.jdx.dev/getting-started.html) and activate it in your shell. You
also need Git, and Docker with Compose v2 for PostgreSQL.

From a fresh clone:

```sh
mise trust
```

```sh
mise install
```

```sh
task setup
```

`task setup` installs the webapp dependencies and the git hooks. With mise activated, entering the
repository runs it again, so a pull that changes the lockfile or the hooks needs no manual step.
`task --list` shows every task.

The setup works when the hooks pass on the whole repository:

```sh
task lint
```

Then start PostgreSQL:

```sh
docker compose up -d postgres
```

Run the API (port 3100) and the webapp dev server (port 5173, proxying `/api` to the API) in two
terminals:

```sh
cargo run -p repsheet-api -- serve
```

```sh
npm run dev --prefix repsheet-webapp
```

[.cargo/config.toml](.cargo/config.toml) gives `cargo run` and `cargo test` the database URL, the
listen address and the super admin credentials of this local stack; a variable set in your
environment takes precedence.

The `postgres_data` volume is tied to the Postgres major version: after a major bump, recreate it
with `docker compose down -v`.

## Running the tests

The API tests need the Compose PostgreSQL running (`docker compose up -d postgres`): each
integration test gets a fresh database through `#[sqlx::test]`.

```sh
task test
```

`task test:api`, `task test:webapp` and `task test:chart` run one suite each, and pass what follows
`--` to the test runner:

```sh
task test:api -- --test api logs_blocks_in_a_workout
```

```sh
task test:webapp -- block-sheet
```

- **API unit tests** live next to the code (`#[cfg(test)]` modules) and need nothing.
- **API integration tests** in [repsheet-api/tests/](repsheet-api/tests/) drive the HTTP router
  against PostgreSQL.
- **Webapp tests** (Vitest and Testing Library) live in
  [repsheet-webapp/src/\_\_tests\_\_/](repsheet-webapp/src/__tests__/) and run in jsdom;
  [repsheet-webapp/pwa.test.ts](repsheet-webapp/pwa.test.ts) checks the web app manifest, the icons
  rendered from the logo and the service worker's routing rules.
- **Chart tests** (helm-unittest) live in [charts/repsheet/tests/](charts/repsheet/tests/) and
  render the chart with no cluster. One suite runs on its own with
  `task test:chart -- --file 'tests/ingress_test.yaml'`.

A new behaviour comes with tests, and a fix with a test that fails without it.

## Coverage

```sh
task coverage
```

It runs the API tests under
[cargo-llvm-cov](https://github.com/taiki-e/cargo-llvm-cov), with the same PostgreSQL as
`task test:api`, and the webapp tests under Vitest's `v8` provider. `task coverage:api` and
`task coverage:webapp` measure one side each. The HTML reports land in `target/llvm-cov/html/` and
`repsheet-webapp/coverage/`, and `task coverage:summary` prints the figures of the last run again.
No threshold applies.

## Pre-commit hooks

The hooks in [.pre-commit-config.yaml](.pre-commit-config.yaml) must pass before a commit is pushed.

```sh
task lint
```

```sh
pre-commit run cargo-clippy --all-files
```

| Hook | Checks | Fix |
| --- | --- | --- |
| `trailing-whitespace`, `end-of-file-fixer` | whitespace | fixes itself; re-stage |
| `check-yaml`, `check-toml`, `check-json` | files parse | fix the syntax |
| `check-added-large-files`, `check-merge-conflict`, `detect-private-key` | accidental content | remove it |
| `yamllint` | YAML style ([.yamllint.yaml](.yamllint.yaml)) | block style, no `---` |
| `hadolint`, `trivy-dockerfile` | the [Dockerfile](Dockerfile) | fix the finding |
| `zizmor` | GitHub workflows and pre-commit configuration: schema and security | fix the finding |
| `check-taskfile` | [Taskfile.yml](Taskfile.yml) matches Task's schema | fix the task |
| `renovate-config-validator` | [renovate.json](renovate.json) is valid and uses no deprecated option | fix the key it names; `renovate-config-validator --migrate` rewrites a renamed one |
| `mise-fmt` | [mise.toml](mise.toml) formatting | fixes itself; re-stage |
| `sqlfluff-lint` | migrations and queries ([.sqlfluff](.sqlfluff)) | `sqlfluff fix <file>` |
| `shellcheck` | shell scripts | fix the finding |
| `helm-docs` | the chart [README](charts/repsheet/README.md) matches `values.yaml` and [README.md.gotmpl](charts/repsheet/README.md.gotmpl) | regenerates itself; re-stage. Document every value with a `# --` comment |
| `helm-lint`, `trivy-chart` | the chart, rendered with [values-lint.yaml](charts/repsheet/values-lint.yaml) | fix the template or values; `trivy-chart` reads its check settings from [.trivy/](.trivy/) and [.trivyignore](.trivyignore) |
| `cargo-fmt` | Rust formatting | fixes itself; re-stage |
| `cargo-clippy` | Rust lints, `pedantic` included, warnings are errors | fix the code |
| `biome-check` | webapp formatting and lints | fixes what it can; fix the rest |
| `tsc` | webapp type checking | fix the types |
| `no-co-authors` | commit message has no co-author or "generated with" line | rewrite the message |

`--no-verify` and `SKIP=` are not the fix: a red hook is a real finding. If a rule is wrong for this
repository, change its configuration in the same pull request and say why. CI runs the same hooks.

## Continuous integration

| Workflow | Triggers on | What it does | Reproduce locally |
| --- | --- | --- | --- |
| [quality](.github/workflows/quality.yaml) | every PR, `main` | `pre-commit run --all-files`, API tests against PostgreSQL, webapp tests, chart tests | `task lint`, then `task test` |
| [coverage](.github/workflows/coverage.yaml) | every PR, `main` | measures API and webapp test coverage; summary on the run's page, HTML reports as artifacts | `task coverage` |
| [build](.github/workflows/build.yaml) | PRs and `main` touching the images' inputs, manual | builds both images on native `amd64` and `arm64` runners, Trivy-scans them, pushes only when asked | `docker build --target api .` and `--target webapp`, then `trivy image` |
| [security](.github/workflows/security.yaml) | every PR, `main`, daily, manual | `trivy fs` on the lockfiles and secrets; daily, `trivy image` on the latest released images | `trivy fs .` |
| [scorecard](.github/workflows/scorecard.yaml) | `main`, weekly, branch protection changes | publishes the [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/therealm-tech/repsheet) results and uploads them to code scanning; never on a PR | — |
| [release](.github/workflows/release.yaml) | tag `v*` | checks the tag matches the committed version, publishes the images with their provenance attestation and CycloneDX SBOM, creates the GitHub release with the SBOMs attached (not for `-rc` tags) | — |
| [chart](.github/workflows/chart.yaml) | tag `chart-*`, manual on such a tag | checks the tag matches `Chart.yaml` and, for a stable tag, the README's `helm install --version`, then pushes the chart to `oci://ghcr.io/therealm-tech/charts`; no GitHub release | `helm package charts/repsheet` |
| [renovate](.github/workflows/renovate.yaml) | daily, manual | runs Renovate, which opens the dependency update PRs; manual runs take a `dryRun` and a `logLevel` input | `npx --package renovate -- renovate --platform=local --dry-run=lookup` |

Merging requires every job of `quality` (`pre-commit`, `test (API)`, `test (webapp)`,
`test (chart)`) and the `filesystem` job of `security`; `build` is path-filtered and informational,
and `coverage` only reports.
CodeQL runs from the repository's default setup, with no workflow file and no local equivalent, and
is not required. Publishing uses the workflow's own `GITHUB_TOKEN` (`packages: write` on the
`release` and `chart` workflows only, plus `id-token: write`, `attestations: write` and
`artifact-metadata: write` on the job that attests the images). The `renovate` workflow needs the
`RENOVATE_TOKEN` secret: a pull request opened with `GITHUB_TOKEN` would trigger no CI.

[renovate.json](renovate.json) covers Cargo, npm, the Dockerfile and Compose images, GitHub
Actions, the pre-commit hooks and [mise.toml](mise.toml). A version no manager knows about takes a
`# renovate: datasource=<datasource> depName=<name>` comment on the line above it, as in the
[Dockerfile](Dockerfile); check that a dry run lists it under `packageFiles with updates`.

Only runs on `main` save the build caches (Docker layers, Rust `target/`), and a run that publishes
restores none: a poisoned cache entry cannot reach a released artefact.

[.bestpractices.json](.bestpractices.json) proposes the answers of the
[OpenSSF Best Practices](https://www.bestpractices.dev/en/criteria/0) form: a change that makes one
of them false updates it in the same pull request.

## Submitting a change

- Commit subjects are short, imperative and lowercase, with an optional `area:` prefix (`api:`,
  `webapp:`, `chart:`, `ci:`, `docker:`); follow `git log --oneline`.
- A pull request is green on CI, updates the documentation it affects, and carries one of the
  labels listed in [.github/release.yaml](.github/release.yaml) so it lands in the right section of
  the release notes.

## Releasing

Releases are cut from an up-to-date `main` with `task release`, which runs
[scripts/release.sh](scripts/release.sh), the only supported way: it bumps the Cargo workspace and
the webapp, commits, tags `vX.Y.Z`, then asks before pushing.

```sh
task release -- 0.2.0
```

Pushing the tag runs the `release` workflow, which publishes the images and the GitHub release.

The Helm chart has its own version and its own `chart-X.Y.Z` tags, cut with the same script:

```sh
task release -- --chart 0.2.0
```

It sets the chart's `version`, and its `appVersion` to the latest stable `vX.Y.Z` tag
(`--app-version` picks another released one), regenerates the chart README, updates the
`helm install --version` of the root README for a stable release, commits, tags `chart-X.Y.Z`, then
asks before pushing. Pushing the tag runs the `chart` workflow, which publishes the chart; the
application's images are released separately, from `vX.Y.Z` tags.
