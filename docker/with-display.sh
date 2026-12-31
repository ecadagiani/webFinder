#!/bin/sh
# Runs a command under xvfb-run, so that the command still receives the signals of the container.
#
# xvfb-run does not forward signals to the command it runs: a stopped container would kill it
# without notice. Here xvfb-run only keeps the screen open, and the command replaces this shell.
set -e

screen=$(mktemp -u)
mkfifo "$screen"
xvfb-run --auto-servernum --server-args='-screen 0 1920x1080x24' \
    sh -c 'echo "$DISPLAY $XAUTHORITY"; exec sleep infinity' > "$screen" &
# Fails, instead of waiting forever, when xvfb-run ends without a screen
read -r DISPLAY XAUTHORITY < "$screen"
rm "$screen"
export DISPLAY XAUTHORITY

exec "$@"
