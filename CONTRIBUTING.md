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

Run the API:

```sh
cargo run -p repsheet-api -- serve
```

Then, in a second terminal, run the webapp as [its README](repsheet-webapp/README.md#usage)
describes.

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

`task test:api`, `task test:webapp`, `task test:chart` and `task test:release` run one suite each,
and pass what follows `--` to the test runner:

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

### Coverage

```sh
task coverage
```

It needs the same PostgreSQL as `task test`. `task coverage:api` and `task coverage:webapp` measure
one side each, and `task coverage:summary` prints the figures of the last run again. The HTML reports
land in `target/llvm-cov/html/` and `repsheet-webapp/coverage/`.

## Pre-commit hooks

The hooks in [.pre-commit-config.yaml](.pre-commit-config.yaml) must pass before a commit is pushed.

```sh
task lint
```

```sh
pre-commit run cargo-clippy --all-files
```

Most hooks either fix the file, to be staged again, or name what to fix. These need more:

| Hook | When it fails |
| --- | --- |
| `sqlfluff-lint` | fix the migration or query by hand: `sqlfluff` lives in the hook's environment, not on your `PATH` |
| `helm-docs` | it regenerated the chart [README](charts/repsheet/README.md): stage it. Edit [README.md.gotmpl](charts/repsheet/README.md.gotmpl) or the `# --` comment of a value, never the output |
| `helm-lint`, `trivy-chart` | the chart is rendered with [values-lint.yaml](charts/repsheet/values-lint.yaml); `trivy-chart` also reads [.trivy/](.trivy/) and [.trivyignore](.trivyignore) |
| `renovate-config-validator` | it names the faulty key of [renovate.json](renovate.json); `npx --package renovate -- renovate-config-validator --migrate` rewrites a renamed option |
| `biome-check`, `tsc` | they run the versions installed in the webapp: run `task setup` if they are missing. Biome fixes what it can |
| `no-co-authors` | it checks the commit message, so `task lint` does not run it: remove the co-author or "generated with" line |

`--no-verify` and `SKIP=` are not the fix: a red hook is a real finding. If a rule is wrong for this
repository, change its configuration in the same pull request and say why. CI runs the same hooks.

## Continuous integration

| Workflow | Purpose | Reproduce locally |
| --- | --- | --- |
| [quality](.github/workflows/quality.yaml) | the hooks and the tests | `task lint`, then `task test` |
| [coverage](.github/workflows/coverage.yaml) | reports test coverage | `task coverage` |
| [build](.github/workflows/build.yaml) | builds and scans both images, on pull requests that touch their inputs | `docker build --target api --tag repsheet-api .`, then `trivy image repsheet-api`; the same with `webapp` |
| [security](.github/workflows/security.yaml) | scans the code and, daily, the latest released images, so a new CVE fails it with no change of yours | `trivy fs .` |
| [scorecard](.github/workflows/scorecard.yaml) | publishes the OpenSSF Scorecard results, never on a pull request | — |
| [release](.github/workflows/release.yaml) | publishes a release of the application from its tag | — |
| [chart](.github/workflows/chart.yaml) | publishes the Helm chart from its tag | `helm package charts/repsheet` |
| [renovate](.github/workflows/renovate.yaml) | opens the dependency update pull requests | `npx --package renovate -- renovate --platform=local --dry-run=lookup` |

Merging requires every job of `quality` and the `filesystem` job of `security`; `build` and
`coverage` are informational. CodeQL runs from the repository's default setup, with no workflow file
and no local equivalent, and is not required. Publishing uses the workflow's own `GITHUB_TOKEN`
(`packages: write` on the `release` and `chart` workflows only, plus `id-token: write`,
`attestations: write` and `artifact-metadata: write` on the job that attests the images). The
`renovate` workflow needs the `RENOVATE_TOKEN` secret: a pull request opened with `GITHUB_TOKEN`
would trigger no CI.

A version that no manager of [renovate.json](renovate.json) knows about takes a
`# renovate: datasource=<datasource> depName=<name>` comment on the line above it, as in the
[Dockerfile](Dockerfile); check that a dry run lists it under `packageFiles with updates`.

Only runs on `main` save the build caches, and a run that publishes restores none, so a poisoned
cache entry cannot reach a released artefact.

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

Releases are cut by the maintainer from an up-to-date `main` with `task release`, which runs
[scripts/release.sh](scripts/release.sh), the only supported way. The first argument names the
artefact, `app` or `chart`, followed by either an explicit semver version or one of `--major`,
`--minor` and `--patch`; a bump flag is refused from a prerelease, which is cut with an explicit
version. `--dry-run` prints the current and target versions, the commit subject and the tag, and
changes nothing.

```sh
task release -- app 0.2.0
task release -- app --minor
```

The application release bumps the Cargo workspace and the webapp, commits, tags `vX.Y.Z`, then
asks before pushing; the question defaults to No and is never asked without a terminal. Pushing the
tag runs the `release` workflow, which publishes the images and the GitHub release.

The Helm chart has its own version and its own `chart-X.Y.Z` tags, cut with the same script:

```sh
task release -- chart 0.2.0
task release -- chart --patch --app-version 0.1.0
```

It sets the chart's `version`, and its `appVersion` to the latest stable `vX.Y.Z` tag
(`--app-version` picks another released one), regenerates the chart README, updates the
`helm install --version` of the root README for a stable release, commits, tags `chart-X.Y.Z`, then
asks before pushing. Pushing the tag runs the `chart` workflow, which publishes the chart; the
application's images are released separately, from `vX.Y.Z` tags.

The release workflows refuse a tag whose version differs from the committed one, so a tag made by
hand fails instead of publishing a mislabelled artefact. The script's own tests
(`task test:release`) only dry-run it and check its refusals, in a throwaway repository.
