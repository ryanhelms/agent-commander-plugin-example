# Agent Commander Example Notes

Example Notes is a dependency-free demonstration built from the [Agent Commander plugin template](https://github.com/ryanhelms/agent-commander-plugin-template). Open Notes, press **Add note**, and select a row to see its details. Notes stay in memory for the lifetime of the plugin process. The plugin needs Node.

```sh
agentctl plugin install ryanhelms/agent-commander-plugin-example@v1.0.0
```

Compare the publisher fingerprint Commander shows during install with this value:

```text
sha256:c81bd10e67526c2474511deda40f46e57a1047b1483c6e51a8360b0123ac541f
```

It is licensed under the [MIT License](LICENSE).

## What is in it

| Path | Content |
| --- | --- |
| `plugin/plugin.json` | The manifest: a Notes place and its declarative page |
| `plugin/server.mjs` | The plugin process: MCP over stdio, plus the page messages |
| `scripts/release.mjs` | Builds and signs the release assets in `dist/` |
| `.github/workflows/release.yml` | Runs the release script and publishes the release when you push a version tag |

Only the `plugin` folder goes into the release archive. Keep everything the plugin needs at run time in it, and nothing else.

## 1. Check conformance

From the repository root, run:

```sh
agentctl plugin conformance --press plugin
```

## 2. Make a publisher key once

Commander checks every release against your publisher key. It pins the key on the first install and refuses any later release signed by another key. If you lose the key, your users cannot update; they must remove the plugin and install it again. Back it up somewhere safe.

You need OpenSSL 3.0 or later. The `openssl` that ships with macOS is LibreSSL and cannot make Ed25519 keys; on a Mac, run `brew install openssl` and put `$(brew --prefix openssl)/bin` first on your `PATH`.

For initial setup, make the key outside every repository. For later releases, use the existing key:

```sh
KEYDIR="$HOME/.config/plugin-keys"
KEYFILE="$KEYDIR/agent-commander-plugin-example.key"
mkdir -p "$KEYDIR" && chmod 700 "$KEYDIR"
(umask 077; set -C; openssl genpkey -algorithm ed25519 > "$KEYFILE")
```

Never commit the key. `.gitignore` ignores `*.key` and `dist/` as a safety net, not as protection.

Print the fingerprint your users will see, and publish it in your README:

```sh
echo "sha256:$(openssl pkey -in "$KEYFILE" -pubout -outform DER | shasum -a 256 | cut -d' ' -f1)"
```

On Linux, use `sha256sum` in place of `shasum -a 256`.

## 3. Store the key as a repository secret

In your repository on GitHub, open **Settings › Secrets and variables › Actions** and add a repository secret:

- Name: `PLUGIN_SIGNING_KEY`
- Value: the whole content of `agent-commander-plugin-example.key`, from `-----BEGIN PRIVATE KEY-----` to `-----END PRIVATE KEY-----`

Or set it with the GitHub CLI, from your own repository's checkout:

```sh
gh secret set PLUGIN_SIGNING_KEY < "$KEYFILE"
```

For more protection, put the secret in a GitHub environment that only version tags can use, and add `environment:` to the job.

## 4. Release

1. Set `version` in `plugin/plugin.json`, such as `1.0.0`, and commit it.
2. Tag that commit with `v` and the same version, and push the tag:

   ```sh
   git tag v1.0.0
   git push origin v1.0.0
   ```

The workflow builds these assets and publishes them as the release for the tag:

| Asset | Content |
| --- | --- |
| `<id>-<version>.tar.gz` | The `plugin` folder, with `plugin.json` at the archive root. The `.` in the ID becomes `-`. |
| `plugin-release.json` | The signed statement: repository, tag, plugin ID, version, and the archive's SHA-256 and size |
| `plugin-release.json.sig` | The Ed25519 signature over the exact bytes of `plugin-release.json` |
| `publisher.pem` | Your Ed25519 public key |

The workflow stops before publishing when:

- the tag is not `v` followed by the version in `plugin.json`;
- the `PLUGIN_SIGNING_KEY` secret is missing or is not an Ed25519 key.

Users then install the release with:

```sh
agentctl plugin install ryanhelms/agent-commander-plugin-example@v1.0.0
```

Commander shows the publisher key and what the plugin asks for, and installs only after the user consents.

For the next release, raise `version`, commit, and push a new tag. Sign every release with the same key.

## Build the assets on your own machine

The release script uses Node and `tar` only. To check what a release would contain, without publishing anything:

```sh
GITHUB_REPOSITORY=ryanhelms/agent-commander-plugin-example GITHUB_REF_NAME=v1.0.0 \
PLUGIN_SIGNING_KEY_FILE="$KEYFILE" \
node scripts/release.mjs
```

It writes the four assets to `dist/` and prints the key fingerprint. `PLUGIN_DIR` and `DIST_DIR` change the input and output folders.

## Rules the plugin must follow

- Write only protocol messages to stdout, one JSON object per line. Write logs to stderr.
- Answer each request within five seconds, and exit within two seconds of stdin closing.
- Push data only to the sources a page declares, and keep each update within 64 KiB.
- Keep the archive to plain files and folders: no symbolic links.

The conformance suite checks these.

## How the workflow is kept safe

- It runs only on a pushed `v*` tag, never on pull requests.
- The workflow has no permissions by default. The job gets only `contents: write`, to create the release.
- The checkout action is pinned by commit SHA, and it does not keep the token in the checkout.
- The signing key reaches the job only through an environment variable. The job writes it to a private temporary file and deletes the file afterwards.
- No `${{ }}` expression appears inside a shell command. The tag reaches the script as `GITHUB_REF_NAME`, which the script checks against the release tag rules.
