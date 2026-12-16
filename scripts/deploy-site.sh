#!/bin/sh
# Replaces the gh-pages branch with the files in site-dist/. The branch only ever holds built files.
set -eu
from=$(git rev-parse --short HEAD)
index=$(mktemp -d)/index
GIT_INDEX_FILE=$index git --work-tree=site-dist add -A -f .
tree=$(GIT_INDEX_FILE=$index git write-tree)
commit=$(git commit-tree "$tree" -m "Website built from $from")
git push --force origin "$commit:refs/heads/gh-pages"
