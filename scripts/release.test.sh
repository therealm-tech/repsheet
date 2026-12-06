#!/usr/bin/env bash
# Tests scripts/release.sh against a throwaway repository: dry runs and
# refusals only, so nothing is ever bumped, tagged or pushed.
set -euo pipefail

script="$(cd "$(dirname "$0")" && pwd)/release.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git init --quiet --bare "$work/origin.git"
git clone --quiet "$work/origin.git" "$work/repo" 2>/dev/null
cd "$work/repo"
git config user.email test@example.com
git config user.name test
git config commit.gpgsign false
git config tag.gpgsign false
git checkout --quiet -b main

mkdir -p charts/repsheet bin
printf '[workspace.package]\nversion = "1.3.2"\n' >Cargo.toml
printf 'version: 0.4.0\nappVersion: "1.3.2"\n' >charts/repsheet/Chart.yaml
printf 'helm install repsheet oci://ghcr.io/therealm-tech/charts/repsheet --version 0.4.0\n' >README.md
printf '#!/bin/sh\n' >bin/helm-docs
chmod +x bin/helm-docs
printf 'bin/\n' >.gitignore
git add -A
git commit --quiet -m init
git tag -a v1.3.2 -m v1.3.2
git push --quiet origin main
git remote set-head origin main
export PATH="$work/repo/bin:$PATH"

failures=0
out=""

run() {
	set +e
	out="$("$script" "$@" 2>&1 </dev/null)"
	status=$?
	set -e
}

expect_ok() {
	local name="$1" pattern="$2"
	shift 2
	run "$@"
	if [ "$status" -eq 0 ] && grep -Eq -- "$pattern" <<<"$out"; then
		echo "ok   $name"
	else
		echo "FAIL $name (exit $status): $out"
		failures=$((failures + 1))
	fi
}

expect_refused() {
	local name="$1" pattern="$2"
	shift 2
	run "$@"
	if [ "$status" -eq 1 ] && grep -Eq -- "$pattern" <<<"$out"; then
		echo "ok   $name"
	else
		echo "FAIL $name (exit $status): $out"
		failures=$((failures + 1))
	fi
}

expect_ok "app: explicit version" '^tag: +v2\.0\.0$' app --dry-run 2.0.0
expect_ok "app: --major" '^tag: +v2\.0\.0$' app --dry-run --major
expect_ok "app: --minor" '^tag: +v1\.4\.0$' app --dry-run --minor
expect_ok "app: --patch" '^tag: +v1\.3\.3$' app --dry-run --patch
expect_ok "chart: explicit version" '^tag: +chart-0\.5\.0$' chart --dry-run 0.5.0
expect_ok "chart: --minor" '^tag: +chart-0\.5\.0$' chart --dry-run --minor
expect_ok "chart: named" '^tag: +chart-0\.4\.1$' chart repsheet --dry-run --patch
expect_ok "chart: app version defaults to the latest stable tag" 'target appVersion: +1\.3\.2' chart --dry-run 0.5.0
expect_ok "help" 'Usage:' --help

expect_refused "no artefact" 'name the artefact' --dry-run
expect_refused "unknown artefact" 'app or chart' --dry-run 1.0.0
expect_refused "no version nor bump flag" 'give a VERSION or one of' app --dry-run
expect_refused "version and bump flag" 'not both' app --dry-run 1.0.0 --minor
expect_refused "two bump flags" 'only one of --major' app --dry-run --minor --patch
expect_refused "not semver" 'must be semver' app --dry-run 1.0
expect_refused "--app-version on app" 'only applies to chart' app --dry-run --app-version 1.3.2 1.4.0
expect_refused "unknown chart" "no chart named 'nope'" chart nope --dry-run --patch
expect_refused "unreleased app version" 'no release tag v9.9.9' chart --dry-run --app-version 9.9.9 0.5.0
expect_refused "existing tag" 'already exists' app --dry-run 1.3.2
expect_refused "usage printed on a usage error" 'Usage:' app --dry-run

printf 'version = "2.0.0-rc1"\n' >Cargo.toml
git commit --quiet -am "rc"
expect_refused "bump from a prerelease" 'not stable' app --dry-run --patch
expect_ok "prerelease cut with an explicit version" '^tag: +v2\.0\.0$' app --dry-run 2.0.0
git reset --quiet --hard HEAD~1

mkdir charts/other
printf 'version: 0.1.0\nappVersion: "1.3.2"\n' >charts/other/Chart.yaml
git add -A
git commit --quiet -m "second chart"
git push --quiet origin main
expect_refused "several charts need a name" 'name the one' chart --dry-run --patch
expect_ok "several charts: tag carries the name" '^tag: +chart-repsheet-0\.4\.1$' chart repsheet --dry-run --patch

echo x >dirty
expect_refused "dirty tree" 'not clean' app --dry-run 2.0.0
rm dirty
git checkout --quiet -b topic
expect_refused "not the default branch" 'not topic' app --dry-run 2.0.0
git checkout --quiet main
git reset --quiet --hard HEAD~1
expect_refused "behind origin" 'behind origin/main' app --dry-run 2.0.0

if [ "$failures" -gt 0 ]; then
	echo "$failures test(s) failed" >&2
	exit 1
fi
echo "all release.sh tests passed"
