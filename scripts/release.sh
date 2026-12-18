#!/usr/bin/env bash
# Publishes a release of the latest commit on main.
#
# What it does (the same gate the "Push Release" workflow runs, then the step that starts its release job):
#   1. checks you are on main with nothing uncommitted, and that the commit is already on GitHub
#   2. runs the tests the workflow runs: `node --test` and `cargo test -p sp-core`
#   3. creates the tag v<version> on that commit and pushes ONLY the tag
# Pushing a v* tag makes .github/workflows/push-release.yml build the Mac, Windows and Linux installers and
# publish a normal (not pre-release) GitHub release for the tag.
#
# Usage:
#   scripts/release.sh                 # tag v<version from package.json>, asks before pushing
#   scripts/release.sh --dry-run       # run every check, change nothing
#   scripts/release.sh --yes           # no question before pushing
#   scripts/release.sh --skip-tests    # skip the local tests (CI still runs them)
#   scripts/release.sh --watch         # after pushing, follow the workflow run (needs the gh CLI)
#   scripts/release.sh --version 3.2.0 # tag v3.2.0 instead; must equal the version in package.json
#
# To release a new version number: change "version" in package.json and src-tauri/tauri.conf.json,
# commit and push, then run this.
set -euo pipefail

cd "$(dirname "$0")/.."

DRY=0; YES=0; TESTS=1; WATCH=0; WANT=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY=1 ;;
    --yes|-y) YES=1 ;;
    --skip-tests) TESTS=0 ;;
    --watch) WATCH=1 ;;
    --version) shift; WANT="${1:-}"; [[ -n "$WANT" ]] || { echo "--version needs a number" >&2; exit 2; } ;;
    -h|--help) sed -n '2,22p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown option: $1 (try --help)" >&2; exit 2 ;;
  esac
  shift
done

say()  { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2; exit 1; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }

REMOTE=origin
BRANCH=main

say "Checking the repository"
[[ "$(git rev-parse --abbrev-ref HEAD)" == "$BRANCH" ]] || fail "Switch to $BRANCH first (you are on $(git rev-parse --abbrev-ref HEAD))."
[[ -z "$(git status --porcelain)" ]] || fail "There are uncommitted changes. Commit or stash them first:
$(git status --short)"
ok "on $BRANCH, nothing uncommitted"

git fetch --quiet --tags "$REMOTE" "$BRANCH" || fail "Could not reach $REMOTE."
HEAD_SHA="$(git rev-parse HEAD)"
if ! git merge-base --is-ancestor "$HEAD_SHA" "$REMOTE/$BRANCH"; then
  if git merge-base --is-ancestor "$REMOTE/$BRANCH" "$HEAD_SHA"; then
    fail "Your latest commit is not on GitHub yet. Run: git push $REMOTE $BRANCH"
  fi
  fail "$BRANCH and $REMOTE/$BRANCH have diverged. Sync them first."
fi
ok "latest commit is on GitHub: $(git log -1 --format='%h %s')"

say "Working out the version"
VERSION="$(node -p "require('./package.json').version")"
CONF_VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
[[ "$VERSION" == "$CONF_VERSION" ]] || fail "package.json says $VERSION but src-tauri/tauri.conf.json says $CONF_VERSION. Make them match."
if [[ -n "$WANT" && "${WANT#v}" != "$VERSION" ]]; then
  fail "--version ${WANT#v} does not match package.json ($VERSION). Change the version in package.json and src-tauri/tauri.conf.json, commit and push, then run again."
fi
TAG="v$VERSION"
ok "release tag will be $TAG"

if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null; then
  fail "Tag $TAG already exists locally (on $(git rev-parse --short "$TAG^{commit}")). Bump the version, or delete the tag if it was a mistake."
fi
if git ls-remote --exit-code --tags "$REMOTE" "refs/tags/$TAG" >/dev/null 2>&1; then
  fail "Tag $TAG already exists on GitHub. Bump the version for a new release."
fi
ok "$TAG is not used yet"

if [[ $TESTS -eq 1 ]]; then
  say "Running the tests (the same two the workflow runs)"
  node --test
  (cd src-tauri && cargo test -p sp-core)
  ok "tests pass"
else
  say "Skipping the local tests (--skip-tests); the workflow still runs them"
fi

say "Ready"
echo "  Tag:    $TAG"
echo "  Commit: $(git log -1 --format='%h %s')"
echo "  Pushing the tag builds installers for macOS (Apple silicon and Intel), Windows and Linux,"
echo "  then publishes a GitHub release. This takes about 30-40 minutes."

if [[ $DRY -eq 1 ]]; then
  say "Dry run: nothing was tagged or pushed."
  exit 0
fi

if [[ $YES -ne 1 ]]; then
  read -r -p "Create and push $TAG now? [y/N] " answer
  [[ "$answer" =~ ^[Yy]$ ]] || { echo "Cancelled. Nothing was changed."; exit 0; }
fi

say "Tagging and pushing"
git tag -a "$TAG" -m "Scripture Pod $TAG" "$HEAD_SHA"
if ! git push "$REMOTE" "refs/tags/$TAG"; then
  git tag -d "$TAG" >/dev/null
  fail "The push failed, so the local tag was removed again. Nothing was published."
fi
ok "pushed $TAG"

REPO_URL="$(git remote get-url "$REMOTE" | sed -E 's#^git@github.com:#https://github.com/#; s#\.git$##')"
echo "  Build progress:  $REPO_URL/actions"
echo "  Release page:    $REPO_URL/releases/tag/$TAG"

if [[ $WATCH -eq 1 ]]; then
  if command -v gh >/dev/null 2>&1; then
    say "Waiting for the workflow run to start"
    sleep 8
    RUN_ID="$(gh run list --workflow push-release.yml --event create --limit 1 --json databaseId --jq '.[0].databaseId' 2>/dev/null || true)"
    if [[ -n "$RUN_ID" ]]; then gh run watch "$RUN_ID" --exit-status; else echo "  Could not find the run yet; open the Actions link above."; fi
  else
    echo "  --watch needs the gh CLI (brew install gh)."
  fi
fi
