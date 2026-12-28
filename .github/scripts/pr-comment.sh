#!/usr/bin/env bash
# Posts a comment on a pull request, or updates the one of an earlier run.
#
#   pr-comment.sh <file>
#
# The first line of the file is a hidden marker, such as <!-- playwright-traces -->, to find the earlier comment.
#
# Env: GH_TOKEN, GITHUB_REPOSITORY, PR_NUMBER
set -euo pipefail

marker=$(head -n1 "$1")
comments="repos/$GITHUB_REPOSITORY/issues/$PR_NUMBER/comments"
id=$(gh api --paginate "$comments" --jq '.[] | select(.user.type == "Bot") | "\(.id) \(.body | split("\n")[0] | rtrimstr("\r"))"' | grep -F " $marker" | tail -n1 | cut -d' ' -f1 || true)

if [ -n "$id" ]; then
    gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -F "body=@$1" --silent
else
    gh api "$comments" -F "body=@$1" --silent
fi
