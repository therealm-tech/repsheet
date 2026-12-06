#!/usr/bin/env bash
# Cuts a release: bumps the committed version of the application or of a Helm
# chart, commits, tags, and asks before pushing. CI publishes from the tag.
set -euo pipefail

usage() {
	cat <<'USAGE'
Usage: scripts/release.sh app (VERSION | --major | --minor | --patch) [--dry-run]
       scripts/release.sh chart [NAME] (VERSION | --major | --minor | --patch)
                          [--app-version APP_VERSION] [--dry-run]

app    bumps the Cargo workspace and the webapp, commits, creates the annotated
       tag vVERSION, then asks before pushing (pushing publishes).
chart  sets `version` in charts/NAME/Chart.yaml and `appVersion` to
       APP_VERSION, regenerates the chart README, updates the `helm install`
       command of the root README (stable releases only), commits, creates the
       annotated tag chart-VERSION (chart-NAME-VERSION when the repository
       holds several charts), then asks before pushing. NAME is required when
       there are several charts and left out otherwise.

VERSION is semver, prerelease allowed (1.4.0, 1.4.0-rc1). --major, --minor and
--patch increment the committed version and reset the lower components; they
are refused from a prerelease, which is only cut with an explicit VERSION.

When the repository already carries the target versions, the current commit
is tagged as is.

Options:
  --app-version APP_VERSION  application release the chart deploys (chart
                             only); defaults to the latest stable vX.Y.Z tag
  --dry-run                  print what would change, change nothing
  -h, --help                 show this help

Examples:
  scripts/release.sh app 0.2.0
  scripts/release.sh app --minor
  scripts/release.sh app 0.2.0-rc1
  scripts/release.sh app --dry-run 1.0.0
  scripts/release.sh chart 0.2.0
  scripts/release.sh chart --patch --app-version 0.1.0
USAGE
}

die() {
	echo "error: $*" >&2
	exit 1
}

usage_error() {
	echo "error: $*" >&2
	usage >&2
	exit 1
}

# GNU and BSD sed disagree on `-i`.
sed_in_place() {
	local file="$1"
	shift
	sed "$@" "$file" >"$file.tmp" && mv "$file.tmp" "$file"
}

dry_run=false
bump=""
version=""
app_version=""
positionals=()

while [ $# -gt 0 ]; do
	case "$1" in
	--dry-run) dry_run=true ;;
	--major | --minor | --patch)
		[ -z "$bump" ] || usage_error "only one of --major, --minor and --patch is accepted"
		bump="${1#--}"
		;;
	--app-version)
		[ $# -gt 1 ] || usage_error "--app-version needs a value"
		app_version="$2"
		shift
		;;
	-h | --help)
		usage
		exit 0
		;;
	-*) usage_error "unknown option: $1" ;;
	*) positionals+=("$1") ;;
	esac
	shift
done

[ ${#positionals[@]} -gt 0 ] || usage_error "name the artefact to release: app or chart"
artefact="${positionals[0]}"
positionals=("${positionals[@]:1}")

semver='^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
stable='^[0-9]+\.[0-9]+\.[0-9]+$'

cd "$(git rev-parse --show-toplevel)"

chart_name=""
case "$artefact" in
app) ;;
chart)
	charts=()
	for f in charts/*/Chart.yaml; do
		[ -f "$f" ] && charts+=("$(basename "$(dirname "$f")")")
	done
	[ ${#charts[@]} -gt 0 ] || die "this repository has no chart under charts/"
	# With a bump flag the only positional is the chart name; without one, the
	# last positional is the version.
	if [ -n "$bump" ]; then
		[ ${#positionals[@]} -le 1 ] || usage_error "unexpected argument: ${positionals[1]}"
		chart_name="${positionals[0]:-}"
	else
		[ ${#positionals[@]} -le 2 ] || usage_error "unexpected argument: ${positionals[2]}"
		if [ ${#positionals[@]} -eq 2 ]; then
			chart_name="${positionals[0]}"
			version="${positionals[1]}"
		else
			version="${positionals[0]:-}"
		fi
	fi
	if [ -z "$chart_name" ]; then
		[ ${#charts[@]} -eq 1 ] || usage_error "several charts (${charts[*]}): name the one to release"
		chart_name="${charts[0]}"
	fi
	printf '%s\n' "${charts[@]}" | grep -qx -- "$chart_name" ||
		die "no chart named '$chart_name' (charts: ${charts[*]})"
	;;
*) usage_error "the artefact is app or chart, got '$artefact'" ;;
esac

if [ "$artefact" = app ]; then
	[ ${#positionals[@]} -le 1 ] || usage_error "unexpected argument: ${positionals[1]}"
	version="${positionals[0]:-}"
fi

[ -z "$app_version" ] || [ "$artefact" = chart ] || usage_error "--app-version only applies to chart"
if [ -n "$bump" ] && [ -n "$version" ]; then usage_error "give a VERSION or a bump flag, not both"; fi
[ -n "$bump" ] || [ -n "$version" ] || usage_error "give a VERSION or one of --major, --minor and --patch"
[ -z "$version" ] || [[ "$version" =~ $semver ]] || usage_error "VERSION must be semver, got '$version'"

if [ "$artefact" = chart ]; then
	chart_dir="charts/$chart_name"
	chart_yaml="$chart_dir/Chart.yaml"
	if [ ${#charts[@]} -eq 1 ]; then tag_prefix="chart-"; else tag_prefix="chart-$chart_name-"; fi
	current="$(sed -n 's/^version: *//p' "$chart_yaml")"
	current_app="$(sed -n 's/^appVersion: *"\{0,1\}\([^"]*\)"\{0,1\}$/\1/p' "$chart_yaml")"
else
	tag_prefix="v"
	current="$(sed -n 's/^version = "\(.*\)"$/\1/p' Cargo.toml | head -n 1)"
fi

if [ -n "$bump" ]; then
	[[ "$current" =~ $stable ]] ||
		die "the committed version '$current' is not stable: pass an explicit VERSION instead of --$bump"
	IFS=. read -r major minor patch <<<"$current"
	case "$bump" in
	major) version="$((major + 1)).0.0" ;;
	minor) version="$major.$((minor + 1)).0" ;;
	patch) version="$major.$minor.$((patch + 1))" ;;
	esac
fi

tag="$tag_prefix$version"
if [ "$artefact" = chart ]; then
	subject="chart: release $version"
	[ ${#charts[@]} -eq 1 ] || subject="chart: release $chart_name $version"
else
	subject="release $version"
fi

default_branch="$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')"
default_branch="${default_branch:-main}"
branch="$(git rev-parse --abbrev-ref HEAD)"

[ -z "$(git status --porcelain)" ] || die "working tree is not clean"
[ "$branch" = "$default_branch" ] || die "releases are cut from $default_branch, not $branch"
git fetch --quiet --tags origin "$default_branch"
[ "$(git rev-list --count "HEAD..origin/$default_branch")" -eq 0 ] ||
	die "$branch is behind origin/$default_branch: pull first"
! git rev-parse --quiet --verify "refs/tags/$tag" >/dev/null || die "tag $tag already exists"

if [ "$artefact" = chart ]; then
	install_cmd="helm install $chart_name oci://ghcr\\.io/therealm-tech/charts/$chart_name --version "
	if [ -z "$app_version" ]; then
		app_version="$(git tag --list 'v*' | grep -v -- - | sort -V | tail -n 1 | sed 's/^v//')"
		[ -n "$app_version" ] || die "no stable vX.Y.Z tag to deploy: pass --app-version"
	fi
	[[ "$app_version" =~ $semver ]] || die "APP_VERSION must be semver, got '$app_version'"
	git rev-parse --quiet --verify "refs/tags/v$app_version^{commit}" >/dev/null ||
		die "no release tag v$app_version: --app-version must name a released application"
	command -v helm-docs >/dev/null || die "helm-docs is needed to regenerate the chart README"
	grep -q "^$install_cmd" README.md || die "README.md has no 'helm install' command to update"
fi

if $dry_run; then
	echo "artefact:        $artefact${chart_name:+ $chart_name}"
	echo "current version: $current"
	echo "target version:  $version"
	if [ "$artefact" = chart ]; then
		echo "current appVersion: $current_app"
		echo "target appVersion:  $app_version"
	fi
	echo "commit subject:  $subject"
	echo "tag:             $tag"
	exit 0
fi

if [ "$artefact" = chart ]; then
	sed_in_place "$chart_yaml" -e "s/^version:.*/version: $version/" -e "s/^appVersion:.*/appVersion: \"$app_version\"/"
	# Same invocation as the helm-docs pre-commit hook, so the output is identical.
	helm-docs --chart-search-root charts
	files=("$chart_yaml" "$chart_dir/README.md")
	if [[ "$version" != *-* ]]; then
		sed_in_place README.md -e "s|^\($install_cmd\)[^ ]*|\1$version|"
		files+=(README.md)
	fi
else
	cargo set-version --workspace "$version"
	(cd repsheet-webapp && npm version "$version" --no-git-tag-version --allow-same-version >/dev/null)
	files=(Cargo.toml Cargo.lock repsheet-webapp/package.json repsheet-webapp/package-lock.json)
fi
git add "${files[@]}"

if git diff --cached --quiet; then
	echo "the repository already carries $version: tagging the current commit"
else
	git commit --quiet --message "$subject"
fi
git tag --annotate "$tag" --message "$subject"
echo "tagged $tag"

push_cmd="git push --atomic origin $branch $tag"
if [ -t 0 ]; then
	printf 'push %s and %s to origin? this publishes the release. [y/N] ' "$branch" "$tag"
	read -r reply
	case "$reply" in
	y | Y | yes)
		$push_cmd
		exit 0
		;;
	esac
fi
echo "not pushed. publish later with: $push_cmd"
