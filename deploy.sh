#!/usr/bin/env bash
# Push the room build to the Hugging Face Space. Run after the Space exists and
# the deploy key is on the account: ./deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
REMOTE="${REMOTE:-git@hf.co:spaces/mohamed999samir/quiz-room}"
if [ ! -d .git ]; then
    git init -q
    git checkout -q -b main
fi
git add -A
git commit -qm "quiz room build $(date -u +%Y-%m-%dT%H:%M:%SZ)" || echo "nothing new to commit"
git remote remove origin 2>/dev/null || true
git remote add origin "$REMOTE"
GIT_SSH_COMMAND="ssh -i $HOME/.ssh/hf -o StrictHostKeyChecking=no" git push -f origin HEAD:main
echo "pushed to $REMOTE"
