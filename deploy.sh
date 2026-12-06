#!/usr/bin/env bash
# Push the room build to the Hugging Face mirror and the GitHub repo, then ask
# Render to redeploy through the service's deploy hook.
set -euo pipefail
cd "$(dirname "$0")"
git add -A
git commit -qm "quiz room build $(date -u +%Y-%m-%dT%H:%M:%SZ)" || echo "nothing new to commit"
GIT_SSH_COMMAND="ssh -i $HOME/.ssh/hf -o StrictHostKeyChecking=no" git push -f git@hf.co:datasets/mohamed999samir/quiz-room HEAD:main
GIT_SSH_COMMAND="ssh -i $HOME/.ssh/id_quizroom -o IdentitiesOnly=yes -o StrictHostKeyChecking=no" git push -f git@github.com:mohamed999samir999-beep/quiz-room.git HEAD:main
if [ -f .deploy-hook ]; then
    curl -fsS -X POST "$(cat .deploy-hook)" >/dev/null && echo "render deploy triggered"
fi
echo "deployed"
