#!/bin/zsh
set -euo pipefail

script_directory="${0:A:h}"
project_root="${script_directory:h:h}"
runtime_config="${project_root}/.wrangler/local/wrangler.json"
state_directory="${STORYGEN2_STATE_ROOT:-${project_root}/.wrangler/local-state}"
wrangler_cli="${project_root}/node_modules/wrangler/bin/wrangler.js"
node_binary="${STORYGEN2_NODE_BINARY:-/opt/homebrew/bin/node}"

if [[ ! -f "${runtime_config}" ]]; then
  print -u2 "StoryGen2's local runtime has not been prepared."
  exit 78
fi

cd "${project_root}"
export CI=1
export NO_UPDATE_NOTIFIER=1
export WRANGLER_SEND_METRICS=false
export WRANGLER_LOG_PATH="${project_root}/.wrangler/wrangler-local.log"

"${node_binary}" "${wrangler_cli}" d1 migrations apply DB \
  --config "${runtime_config}" \
  --local \
  --persist-to "${state_directory}"
