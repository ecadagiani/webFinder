# Run the image without Compose

[Back to the README](../README.md)

Build the image:

```bash
docker build --tag webfinder .
```

Write [`config.json`](configuration.md) at the root of the repository, where Git ignores it. Then run the image on a network where it can reach MongoDB. Here, `example_default` is the network of the example, whose MongoDB is called `mongo`:

```bash
docker compose -f example/compose.yml up --detach mongo
docker run --rm --init \
    --cap-drop ALL \
    --security-opt no-new-privileges:true \
    --security-opt seccomp=docker/chromium-seccomp.json \
    --network example_default \
    --volume "$PWD/config.json:/app/config.json:ro" \
    webfinder
```

Keep these options:

- `seccomp=docker/chromium-seccomp.json` allows the system calls that the sandbox of Chromium needs. Without it, Chromium does not start, and the log says `Target closed`.
- `--init` removes the Chromium processes that have ended.
- `--cap-drop ALL` and `no-new-privileges` take away privileges that webFinder does not need.

To mount a [plugin](plugins.md), add `--volume "$PWD/Plugin.js:/app/src/plugins/Plugin.js:ro"`.

## With a visible browser

For a browser that is not headless, for example for a plugin that needs its developer tools, build the `headful` target and set `browserOptions.headless` to `false`. This image runs a virtual screen:

```bash
docker build --target headful --tag webfinder:headful .
```
