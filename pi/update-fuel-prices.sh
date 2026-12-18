#!/usr/bin/env bash
# The hourly runner. Lives on the Pi at ~/fuel/update-fuel-prices.sh, scheduled from
# the user crontab (see main README). The copy in the repo (pi/update-fuel-prices.sh)
# is kept byte-identical to the live one, so `diff` shows drift and an SD card death is
# a copy-paste, not a reconstruction. secrets.env stays on the Pi only.
set -uo pipefail
export PATH="/usr/bin:/usr/local/bin:$PATH"
source "$HOME/fuel/secrets.env"
cd "$HOME/fuel/fuel-calc" || exit 1

log(){ echo "$(date): $*"; }

# Every git command below runs with these settings. They are carried here, not in the
# checkout's own config, so a re-cloned repo gets them without anyone remembering to.
#   gc.auto=0, maintenance.auto=false
#       git must not tidy the checkout in the background: on 2026-12-16 that tidy-up
#       held a lock the hourly pull needed, and the checkout stayed jammed for 42
#       hours (pi/README.md, "When the checkout gets stuck").
#   core.fsync=all
#       a commit is on the card before git reports it done, so losing power a moment
#       later cannot leave an empty object or ref behind.
#
# And no step may wait for ever. This script runs under a lock, so one that hangs would
# quietly skip every later hourly run. git and node put no time limit of their own on
# a connection that stalls, so each gets one here, in seconds. A step stopped at its
# limit fails the attempt like any other error, and a lock file it leaves behind is
# cleared at the start of the next one. The FUEL_* variables exist for testing only —
# the crontab sets neither.
GIT_LIMIT="${FUEL_GIT_LIMIT:-120}"       # any one git command; they normally take seconds
FETCH_LIMIT="${FUEL_FETCH_LIMIT:-720}"   # the whole price fetch; normally 1-5 minutes
stopped(){ [ "$1" -eq 124 ] || [ "$1" -eq 137 ]; }   # how timeout reports "I had to stop it"
git(){
  local rc
  command timeout -k 10 "$GIT_LIMIT" git -c gc.auto=0 -c maintenance.auto=false -c core.fsync=all "$@"
  rc=$?
  if stopped "$rc"; then log "git $1 was still running after ${GIT_LIMIT}s — stopped." >&2; fi
  return "$rc"
}

online(){ curl -sfI --max-time 10 https://github.com >/dev/null 2>&1; }
tries=0
while ! online; do
  tries=$((tries+1))
  if [ "$tries" -ge 10 ]; then
    log "no network after $tries tries, skipping this run."
    exit 0
  fi
  sleep 15
done

# Make the checkout an exact copy of what GitHub has, whatever the last run left
# behind. The Pi only mirrors the repo and writes data/, and every run fetches the
# prices afresh, so nothing local is worth keeping — while anything left over (a pull
# cut off half-way, a lock file from a git that died with the power, a commit that
# never got pushed) used to block every later run until someone logged in.
sync_checkout(){
  local locks unpushed
  # The crontab's flock means no other runner exists, and git's background work is off
  # (above), so a lock file found here was left by a git that died. No check for a
  # live git process: a stray one would block the repair for good, and the worst
  # this can do to someone working here by hand is make their one command fail.
  locks=$(find .git -name '*.lock' 2>/dev/null)
  if [ -n "$locks" ]; then
    log "removing lock file(s) left by a git that died:" $locks
    find .git -name '*.lock' -delete
  fi
  git fetch --quiet origin main || return 1
  if [ -n "$(git status --porcelain --untracked-files=no 2>&1)" ]; then
    log "the checkout had uncommitted changes (a pull or a run cut short) — discarding them."
  fi
  unpushed=$(git rev-list --count origin/main..HEAD 2>/dev/null)
  if [ "${unpushed:-0}" != 0 ]; then
    log "dropping $unpushed commit(s) that never reached GitHub — this run fetches fresh prices."
  fi
  git checkout --quiet --force --no-track -B main origin/main
}

run_once(){
  local rc
  sync_checkout || return 1
  timeout -k 15 "$FETCH_LIMIT" node scripts/build-prices.mjs
  rc=$?
  if stopped "$rc"; then log "the price fetch was still running after ${FETCH_LIMIT}s — stopped."; fi
  [ "$rc" -eq 0 ] || return 1
  if [ -n "$(git status --porcelain data/)" ]; then
    git add data/
    git commit -m "chore: update fuel prices" --quiet || return 1
    git push --quiet origin main || return 1
    log "prices updated and pushed."
  else
    log "no price changes."
  fi
  # The dead-man's switch pings only after a fully successful run — after the push
  # when there was one. ${FF_PING_URL:-} not $FF_PING_URL: set -u would otherwise
  # turn a missing variable into "no prices" instead of "no ping".
  if [ -n "${FF_PING_URL:-}" ]; then
    curl -fsS --max-time 10 "$FF_PING_URL" > /dev/null \
      || log "heartbeat ping failed (ignored)"
  fi
  return 0
}

for attempt in 1 2 3; do
  run_once && exit 0
  log "attempt $attempt failed, retrying in 30s."
  sleep 30
done
log "all attempts failed this run."
exit 1
