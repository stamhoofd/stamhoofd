# Stamhoofd CLI

`stam` is the development CLI for this repository. It manages local setup, shared services, app processes, development configuration, database helpers, SSO helpers, tests, and cleanup.

## Quick Start

```bash
source .development/install-node.sh
pnpm install
pnpm run build:shared
pnpm stam setup
pnpm stam dev all
```

The bootstrap script installs the Node version from `.nvmrc` and prepares the pnpm version pinned in the root `package.json` through Corepack. If only pnpm needs repair, run `corepack enable` followed by `corepack install`, or run `stam setup pnpm` when the CLI alias is already available.

The installed `stam` shortcut executes the Node launcher directly. After building,
the launcher runs the CLI in the same process, so Ctrl+C waits for command cleanup
before returning to the shell. Reinstall older copied shortcuts with
`pnpm stam setup shortcut` to use this launcher behavior. Both `stam` and `pnpm stam`
put the repository's `node_modules/.bin` first on the CLI's `PATH`, including for child processes.

Run `pnpm stam setup shortcut` to install `shared/cli/bin/stam` as `/usr/local/bin/stam` and standalone Bash/Zsh completion files using sudo. This removes the need to type `pnpm` or run commands in the project root. Setup also removes the legacy `stam` function blocks from `.zshrc` and `.bashrc`; restart your terminal or run `unset -f stam` if the old function is still loaded. Afterwards, `stam setup` performs the normal setup checks.

Setup lists the binary shortcut under **Optional**, with its installation command
when missing, non-executable, or different from this checkout's current shortcut or completions.
Run `stam setup shortcut` to replace an outdated copy. Optional checks do not block
development readiness or appear in recommended fixes.
Shortcut installation creates `/usr/local/bin` only when missing and ensures the
platform completion directories exist before installing files.

Setup also checks the repository-local npm for trusted publishing under **Optional**.
Run `pnpm install` at the repository root to install the pinned version.

When the private DevOps checkout is present, a **DevOps** section follows Optional.
It checks OpenTofu, Scaleway CLI, 1Password CLI, TFLint and Sentry CLI. Run `pnpm install`
at the repository root to install the pinned `sentry-cli` for source-map uploads.
These checks are also optional and never authenticate or provision cloud
resources. DevOps owns the definitions in `devops/cli/setup-checks.ts`.

Open the dashboard URL printed by the CLI, or run `pnpm stam status` to see active services, instances, URLs, and credentials.

Run `pnpm stam --help` or `pnpm stam <topic> --help` for command help.

`stam setup` offers available repairs for failed required checks and rechecks them
after confirmation. This includes reapplying Linux DNS configuration when resolution
fails, repairing mismatched macOS resolver contents (with overwrite confirmation),
and restarting shared services when macOS CoreDNS or Caddy container ports are unhealthy.
Each repair runs at most once per invocation; unresolved checks retain their guidance.

Setup check failures must declare a `remediation`: a registered action, or manual
instructions with a reason automation is unavailable. The action registry in
`src/workflows/setup-machine.ts` owns each repair's displayed command, label, and
execution so a runnable command cannot accidentally be omitted from recommendations.

The CLI build clears its own compiled output before compiling so commands removed or renamed between revisions cannot remain discoverable by oclif.

## For CLI Users

### Documentation images

`pnpm stam docs image build <tag>` builds the docs Node server image locally for
`linux/amd64`. `pnpm stam docs image publish <tag>` pushes that existing image to
`STAM_DOCS_REGISTRY`, using supplied credentials or an existing runtime login.
Both commands prefer Podman and fall back to Docker when Podman is not installed;
set `STAMHOOFD_CONTAINER_RUNTIME=podman` or `docker` to select one explicitly.
Use the same runtime for building and publishing (and any external login). Neither needs the private DevOps
checkout. See [the docs image guide](../../docs/README.md). Publication does not deploy.
Use `--latest` to push the requested tag first and then point `latest` to the same
local image, or `--no-latest` to publish only the requested tag. If omitted, the CLI
asks "Point the 'latest' tag to this image as well?" with a default of No, before
reading credentials. Noninteractive publication requires one of these flags.
Both pushes share the same authentication scope; a failed version push leaves
`latest` untouched. An explicitly requested `latest` tag is pushed only once.
`--environment <name>` resolves publishing configuration through the optional
DevOps provider when `STAM_DOCS_REGISTRY` is unset. Explicit registry configuration
bypasses that provider entirely. The provider prompts for an environment in a
terminal; noninteractive use requires the flag. Custom environment names are accepted.
`STAM_DOCS_REGISTRY_USERNAME` and `STAM_DOCS_REGISTRY_PASSWORD` must be supplied
together as nonempty values. When the registry is unset, this pair overrides the
provider's credentials while retaining its selected destination; provider lookup
still requires its infrastructure access. Without the provider, set the registry too.
Supplied credentials use password stdin and invocation-owned authentication files
(directory mode `0700`, initial file mode `0600`), removed after success, failure or
handled cancellation. Podman uses an explicit authfile without persistent Docker
auth fallback; Docker uses an isolated config without credential helpers. Existing
runtime auth is not modified, and there is no logout. With an explicit registry and
no credential variables, the existing external-login path remains available.
The isolated Docker config preserves the selected daemon context and its TLS
connection material, plus Docker connection environment overrides; only registry
auth is replaced. Connection files are removed with the temporary config.
The installed Docker CLI resolves the effective connection, including
`DOCKER_CONTEXT` and `DOCKER_HOST` precedence; the publisher does not impose its own.
When the optional DevOps checkout is present, `pnpm stam test devops` runs its tests
through the standard test command; it is also included in `stam test unit`.

### Shell completion

`stam setup shortcut` installs standalone completions alongside the launcher:

| Platform | Bash                                          | Zsh                                               |
| -------- | --------------------------------------------- | ------------------------------------------------- |
| Linux    | `/usr/share/bash-completion/completions/stam` | `/usr/share/zsh/site-functions/_stam`             |
| macOS    | `$(brew --prefix)/etc/bash_completion.d/stam` | `$(brew --prefix)/share/zsh/site-functions/_stam` |

The installed files do not depend on a user's cache or checkout path. Re-run setup
after command/flag changes; `stam setup` detects missing or outdated files.
`--dry-run` previews the destinations. Bash needs bash-completion enabled, and Zsh
needs its usual `compinit` initialization. On macOS, setup displays
[Homebrew shell-completion guidance](https://docs.brew.sh/Shell-Completion): load
Homebrew's Bash completion integration, or run `brew shellenv` before Zsh's
`compinit`. Setup does not edit these shell preferences.

For manual installation, export `stam completion bash --standalone` or
`stam completion zsh --standalone` into the shell's completion search directory.
Fish is not supported.

The `completion` wrapper and upstream `autocomplete` helpers are hidden from help
listings and generated suggestions; direct invocation and their `--help` remain available.

Alternatively, keep completion in your own shell configuration:

Install the `stam` shortcut first (`pnpm stam setup shortcut`). Generate an activation
file once, from inside the checkout, for your shell:

```bash
mkdir -p ~/.config/stam
stam completion bash > ~/.config/stam/completion.bash

# Add this line to ~/.bashrc (or the startup file used by your login shell)
source ~/.config/stam/completion.bash
```

```zsh
mkdir -p ~/.config/stam
stam completion zsh > ~/.config/stam/completion.zsh

# Add this line to ~/.zshrc
source ~/.config/stam/completion.zsh
```

Command and flag suggestions use `@oclif/plugin-autocomplete` with space-separated
topics. A small shell bridge adds live values for
`stam docs image publish <tag> --environment <TAB>` (Bash may need two Tabs).
The equals form, `--environment=<TAB>`, is supported too.
Suggestions come only from the active checkout's local operator configuration;
completion does not prompt, read credentials or query infrastructure. An absent
optional provider gives no environment suggestions. Explicit custom names remain
valid and do not have to appear in the list. The launcher prepares the CLI and
optional compiled provider before each request, including from nested directories.

Generated command/flag scripts live in oclif's user-private cache directory
(`$XDG_CACHE_HOME/@stamhoofd/cli/autocomplete` on Linux, defaulting to
`~/.cache/@stamhoofd/cli/autocomplete`). Environment names are requested at Tab time,
not embedded in generated scripts or persisted in a value cache. Regenerate the
activation file from the checkout after changing commands or flags, then source it
again; live environment values need no regeneration. Sourcing the saved file works
from any directory and does not run generation at shell startup. Dynamic
environment completion supports Bash and Zsh, not Fish or PowerShell. Use
`stam completion`, rather than the plugin's plain `stam autocomplete` setup, to
include the live environment bridge. Live environment requests require `stam` on
PATH and a working directory inside the checkout so its wrapper can locate the repository.

### Commands

#### Command telemetry

`BaseCommand` owns the telemetry scope around oclif's execution lifecycle, including
command cleanup. All main CLI commands extend this base, including release and
translation commands. Common quiet/verbose flags are inherited. It parses once
before resolving verbosity and reuses that result when the command requests its
typed arguments. Help flags and invalid arguments do not
start a telemetry SDK. Nested commands reuse the invocation's terminal, SDK and
cancellation signal. Command code should not call `withCliTelemetry` itself.
Normal mode shows descriptive operations; `--verbose` adds command child spans,
command diagnostics and subprocess output. Machine-readable command results remain
on stdout, diagnostics on stderr. Verbose subprocess progress shows the full quoted,
redacted command in dim text, nested under its enclosing operation. Explicit
descriptive labels retain normal styling. `NO_COLOR` disables styling, and
`label: false` suppresses subprocess progress (used by quiet probes).

Use `exec` for checked subprocesses and `execResult` when nonzero exit codes are
part of the command's protocol. Both use the invocation signal, process-library
limits and redacted errors. `env` is a complete environment; the transitional
`run` adapter retains ambient-environment merging and `{ status, stdout, stderr }`
for existing callers. Native stdio suspends progress while the child owns the
terminal; inherited stdin retains streamed diagnostics. Credential capture must
use a sanitizer, not native stdio.
Use `execSudo(args, options?)` for short privileged setup operations. It shows
`? sudo …` above the password prompt, then replaces the interaction with `✓ sudo …`
on success. Failures retain their output. Sudo uses `-S` to route its prompt through
stderr while reading inherited terminal stdin with echo disabled; the CLI never
reads the password. Command labels and output retain credential redaction.
Without interactive stdin it uses native stdio. DNS, port-redirect and shortcut
installation share this helper; general interactive subprocesses retain `exec`.
DNS and port-redirect setup preview their sudo commands once before confirmation,
then pass `label: false` to `execSudo`. In this mode sudo owns native terminal IO
with live rendering suspended, and the enclosing task produces one completion line.
Failures identify the command. Port redirects are checked before completion; sudo
probes stay in the caller's terminal session so they can reuse cached credentials.
Installing DNS configuration does not imply that CoreDNS is running.

Prompts go through `runtime/prompts` (exported as `prompts` for DevOps), which
suspends live regions and passes the invocation's abort signal to Inquirer.
`step` now creates a labelled span instead of an independent spinner. Tables and
development status views share regions on the same terminal coordinator. Their
logs are diagnostics; direct command results and static result tables remain stdout.

Development applications and the statistics syncer use the instrumented process
runner with continuous output and POSIX process-group cancellation. Ctrl+C stops
them with SIGTERM and escalates after two seconds. Development applications omit
the process spinner and Stam log gutters, retaining application prefixes and the
URL/status line. Session teardown and test
container cleanup use `withCliCleanup`, so an already-cancelled operation does not
skip cleanup subprocesses; another interrupt can cancel cleanup. Detached browser
launchers remain best-effort and are deliberately not tied to the command lifetime.

The development orchestrator in `packages/node/dev-tools/src/concurrently.ts` keeps application prefixes
and all stdout/stderr, including shutdown errors. During cancellation it suppresses
expected signal/success exit notices and repeated SIGTERM announcements. Nonzero
exit codes and unexpected signals remain visible with short process names;
`--verbose` retains full orchestration diagnostics. The wrapper lives outside
the CLI's `dist` so shared CLI rebuilds cannot remove it before the apps start.

#### Development logs and status

The `all`, `instance`, and `backend` targets show a compact local trace waterfall
for backend requests and jobs, with failure branches and the most significant
timings. Application logs print immediately, tagged with the same `#trace` as
their waterfall when they have a trace context. Logs without one are still
printed. Development telemetry stays local even if OTLP endpoints are configured.

Use `--trace-detail summary|compact|full` to change the presentation, and
`--trace-filter` (or `STAM_DEV_CAPTURE`) to select a request or job, for example
`stam dev backend --trace-filter 'PATCH /invoices' --trace-detail full`.
`--quiet` keeps traces with failures, warnings or known omissions. Neither
selector nor detail changes application logs or what the process captures.

Development lifecycle transport and typed producer adapters live in
`packages/node/dev-tools`. The CLI bootstrap prepares this independent package;
the docs target prepares its observability dependencies too. Its output survives CLI rebuilds.
`openDevEventChannel` owns a private temporary
Unix socket per session. Emitters use `STAM_DEV_SOCKET`, `STAM_DEV_SESSION` and
`STAM_DEV_TRACEPARENT`; supervised children can share `STAM_DEV_PROCESS_ID` and
`STAM_DEV_GENERATION`. These are runtime metadata, never build inputs.
Events are versioned NDJSON with app, process identity, monotonic generation and
sequence; build events also carry a cycle ID. Frames and emitter queues are bounded.
An unavailable receiver never prevents an app from running. Ordinary logs continue
on stdout/stderr. Call emitter `close()` to drain final events before exiting.

The CLI correlates build and startup spans using the explicit parent trace context.
Build cycles and server availability are independent: a failed rebuild keeps a
previously ready server orange; failure before readiness is red. New cycles clear
build failures only after success. Old process generations and completed cycles
cannot overwrite newer state. Structured readiness takes precedence over log
parsing and listener availability; listener loss remains a fallback failure check.
Shutdown ends unfinished spans with `dev.outcome=cancelled` rather than ERROR.
Span durations use producer monotonic timestamps, so synchronous compilation delaying
socket delivery cannot collapse a long build to zero seconds. Backend inspector
ports are allocated by `buildPorts` with the instance offset, starting at 5858
(API), 5859 (stats) and 5860 (renderer). They participate in availability checks
and session reservations. The supervisor receives them through `STAM_DEV_*_INSPECT_PORT`.
VS Code attaches using its Node process picker, so it also works with shifted ports.

The `shared-build` entry point wraps each normal `pnpm run build:shared` invocation and
reports its result even when every Turbo task is cached. The ready marker is only
written after success; failed builds keep the watcher alive for the next edit.
The `watch-typescript` entry point uses TypeScript's solution-builder watch callbacks to
report backend compilation cycles, preserving compiler diagnostics and runtime
tsconfig semantics. Backend watch commands preserve asset preparation before compilation.
Turbo passes `STAM_DEV_*` through shared builds without including their values in cache keys.

The `supervise` entry point gives each app incarnation an identity and reports its exit even
when the app crashes before it can emit readiness. Backend boot calls
the shared `ApplicationLifecycle.ready` after initialization (and HTTP listening where applicable);
API seeds/background jobs remain asynchronous. Vite reports listener availability,
not a fictitious whole-app compilation: modules still transform on demand. Nuxt
reports its explicit build hooks and is ready after the app bundle, Nitro compilation
and listener are ready. Nitro rebuild failures/recovery use its structured hooks too.
These independently compiled adapters remain usable while Turbo rebuilds the CLI itself.
Restart the development session after editing tooling code.

`stam dev all --docs` keeps application logs above one compact footer:

```text
dashboard  api  docs  webshop  renderer  stats
```

Only apps selected by the target appear. Labels use short application names and
are dimmed; links are underlined OSC-8 hyperlinks. Link destinations follow the
selected environment and workspace. Colors indicate:

- **Blue:** starting or restarting.
- **Green:** the app reported readiness (listener checks are a fallback for uninstrumented processes).
- **Orange:** a warning/error was observed in the last 30 seconds, or shared services are unavailable.
- **Red:** a reported crash/process failure, or two consecutive missed listener checks after running.

Listener checks run once a second and are availability checks, not full application
health checks. Structured build/readiness events drive instrumented apps. Warnings are
recognized from explicit warning/error markers, not merely because a tool uses
stderr. Statistics has no listener: its status follows boot and supervisor events.
The CLI owns its command SDK; application executables own their runtime SDK.
The supervisor preloads a diagnostics-channel adapter that sends lifecycle events
without introducing a CLI dependency into application code.
Unrecognized logs still pass through unchanged.

Output is attributed to `shared`, `apps` or `docs`; app logs use short names
assigned by `stam`. Shared-build output is spooled to a private temporary
file and replayed to stderr on failure. Successful builds (including their warnings)
show only the lifecycle summary; cancellation discards the spool. `--verbose`
streams all output, including cached shared-build logs. Setup, service
preparation and route configuration have descriptive spans; their command spans
are visible only with `--verbose` and remain available in exported traces in either
mode. A failed supervised command stops sibling processes so the session cannot
silently remain half-running.

`STAM_DEV_VERBOSE` propagates `--verbose` to owned scripts. The TypeScript watcher
suppresses routine watch-status text at the source, but always reports diagnostics.
Application/tool output is never discarded based on matching its rendered text.
Shared builds consume Turbo's documented `--json` output: only Turbo-owned
`info` records are omitted, while task stdout/stderr, Turbo warnings/errors and
unknown records are forwarded. Turbo strips ANSI styling in this mode; verbose
sessions retain native tool output. pnpm uses `PNPM_CONFIG_LOGLEVEL=warn` and
Consola uses `CONSOLA_LEVEL=1`, preserving warnings and errors. Local startup and
migration debug messages are gated at the source; verbose and unmanaged processes
retain them. Test migrations buffer runner progress and replay it on failure.
Nuxt components that override Consola's level or write directly also retain their
banners; neither is suppressed through rendered-text matching.
Supervised Node processes publish debugger discovery through HTTP only in normal
mode, suppressing the inspector banner while retaining debugger access and errors.
Backend listener/startup messages use debug; lifecycle summaries report readiness.

The footer clears on shutdown. Redirected output has plain labels without cursor
updates or OSC hyperlinks; identical status lines are not repeatedly printed.

`stam devops infra` uses the same runtime. Setup, apply, sync,
bootstrap and validation show labelled OpenTelemetry
operations and timings by default, grouped by environment and vault. Interactive
stderr gets live progress; redirected output gets plain start/completion lines.
`--verbose` adds command invocations and subprocess output. Credential JSON is
shown with values redacted. `--quiet` suppresses normal progress and diagnostics.
Setup shows the operator plan before asking for approval in normal mode.
Trace/span IDs remain in telemetry. Failures include command, exit code and
redacted stderr; empty or truncated stderr is marked.

The CLI only wires the SDK, verbosity and grouping. Reusable rendering and process
instrumentation live in `@stamhoofd/node-opentelemetry-terminal` and
`@stamhoofd/node-opentelemetry-process`. The optional DevOps bootstrap depends on their
builds through the CLI and its explicit process-library task dependency.

The command creates an OpenTelemetry trace and allows up to two seconds for exporter
shutdown on success and failure. Telemetry failures produce a separate warning and
preserve the command result; terminal cleanup happens before exporter shutdown.
Remote export is opt-in: set `OTEL_EXPORTER_OTLP_ENDPOINT` or
`OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` for OTLP/HTTP JSON, and optionally
`OTEL_EXPORTER_OTLP_HEADERS`. Without an endpoint, traces remain local and operation
diagnostics still work. Legacy DevOps deployment commands retain their existing logger.

One `@stamhoofd/node-terminal` coordinator owns progress for each invocation.
`withCliPrompt` suspends progress during confirmation/account selection, retaining
updates and buffering coordinated diagnostics (up to 64 KiB). `infra tf` suspends
progress around native OpenTofu stdio so interactive input and machine-readable
stdout retain their original behavior; its native output is not verbosity-filtered
or redacted. Credential reads always use captured, sanitized output.

SIGINT/SIGTERM abort active instrumented subprocesses, with a two-second grace
period before SIGKILL. Noninteractive subprocesses use a POSIX process group.
Captured output is limited to 16 MiB of characters and diagnostic output to 1 MiB;
overflowing capture fails rather than returning successful partial JSON. Failure
summaries repeat stderr only when it was not fully presented (including quiet mode).
The CLI uses an always-on local sampler; remote export remains opt-in.

| Area         | Command                                | Purpose                                                                    |
| ------------ | -------------------------------------- | -------------------------------------------------------------------------- |
| Build        | `pnpm stam build`                      | Build shared packages and all app packages for the selected environment.   |
| Setup        | `pnpm stam setup`                      | Check the machine, offer fixes, and recheck for newly revealed issues.     |
| Setup        | `pnpm stam setup node`                 | Install the Node.js version from `.nvmrc` using fnm or nvm.                |
| Setup        | `pnpm stam setup pnpm`                 | Repair the pinned pnpm runtime through Corepack.                           |
| Setup        | `pnpm stam setup vcs`                  | Validate and repair Git and existing JJ repositories.                      |
| Setup        | `pnpm stam setup mysql`                | Choose where MySQL runs on this computer (see MySQL mode).                 |
| Setup        | `pnpm stam setup dns`                  | Configure local `.stamhoofd` DNS.                                          |
| Setup        | `pnpm stam setup privileged-ports`     | Configure Linux privileged port redirects with iptables.                   |
| Setup        | `pnpm stam setup caddy`                | Install Caddy with Homebrew on macOS.                                      |
| Setup        | `pnpm stam setup cert`                 | Trust the local Caddy HTTPS authority.                                     |
| Development  | `pnpm stam dev all`                    | Start shared services and the full app stack.                              |
| Development  | `pnpm stam dev all --docs`             | Same as `dev all`, and also start the docs site.                           |
| Development  | `pnpm stam dev docs`                   | Start only the docs site.                                                  |
| Development  | `pnpm stam dev backend`                | Start backend apps for the current instance.                               |
| Development  | `pnpm stam dev frontend`               | Start frontend apps only.                                                  |
| Development  | `pnpm stam dev instance`               | Start this workspace instance using shared services.                       |
| Development  | `pnpm stam storybook`                  | Run the `@stamhoofd/ui` Storybook; `--lan` opens it to phones on the LAN.  |
| Services     | `pnpm stam services up`                | Start shared Docker services.                                              |
| Services     | `pnpm stam services status`            | Show shared service status.                                                |
| Services     | `pnpm stam services logs`              | Tail shared service logs.                                                  |
| Services     | `pnpm stam services restart`           | Restart shared services with interactive progress output.                  |
| Services     | `pnpm stam services down`              | Stop shared services.                                                      |
| Services     | `pnpm stam services stop`              | Alias for `pnpm stam services down`.                                       |
| Status       | `pnpm stam status`                     | Show shared services, active instances, URLs, and credentials.             |
| Config       | `pnpm stam config explain`             | Explain resolved instance config.                                          |
| Config       | `pnpm stam config print`               | Print resolved domains and backend environment values as JSON.             |
| Database     | `pnpm stam db shell`                   | Open a MySQL shell for the current local database.                         |
| Database     | `pnpm stam db migrate`                 | Build shared packages and run migrations.                                  |
| SSO          | `pnpm stam sso config`                 | Print local SSO client, user, and issuer settings.                         |
| SSO          | `pnpm stam sso start [redirect-uri]`   | Start Keycloak and import the local realms.                                |
| SSO          | `pnpm stam sso logs`                   | Tail Keycloak logs.                                                        |
| SSO          | `pnpm stam sso stop`                   | Stop the local Keycloak container.                                         |
| Report       | `pnpm stam platform-report start`      | Migrate the statistics database, start Metabase with the report, and sync. |
| Report       | `pnpm stam platform-report dashboards` | Rewrite the report's questions and dashboards in Metabase.                 |
| Report       | `pnpm stam platform-report config`     | Print the Metabase URL, login, and data source settings.                   |
| Report       | `pnpm stam platform-report logs`       | Tail Metabase logs.                                                        |
| Report       | `pnpm stam platform-report stop`       | Stop the local Metabase container.                                         |
| Tests        | `pnpm stam test unit`                  | Run unit tests with isolated MySQL.                                        |
| Tests        | `pnpm stam test coverage`              | Run package coverage with isolated MySQL.                                  |
| Tests        | `pnpm stam test e2e`                   | Run Playwright tests.                                                      |
| Tests        | `pnpm stam test all --ci`              | Run unit and E2E tests in CI mode.                                         |
| Checks       | `pnpm stam check lint`                 | Run each package's owning linter across the monorepo.                      |
| Checks       | `pnpm stam check typecheck`            | Run TypeScript checks across the monorepo.                                 |
| Checks       | `pnpm stam check all`                  | Run formatting, lint, and TypeScript checks.                               |
| Release      | `stam release`                         | Select release steps, publish a new version or resume a release.           |
| Translations | `pnpm stam translate`                  | Show translation help; never modify files without a subcommand.            |
| Translations | `pnpm stam translate auto`             | Replace keys, clean up translations, and machine-translate.                |
| Translations | `pnpm stam translate manual keys`      | Replace translation keys.                                                  |
| Translations | `pnpm stam translate manual cleanup`   | Merge duplicates and remove unused keys.                                   |
| Translations | `pnpm stam translate manual machine`   | Machine-translate missing translations.                                    |
| Translations | `pnpm stam translate manual source`    | Wrap untranslated source text in translation calls.                        |
| Translations | `pnpm stam translate manual review`    | Review machine translations identical to the original.                     |
| Translations | `pnpm stam translate maintenance`      | Show specialist cache, key, and repair tools.                              |
| Cleanup      | `pnpm stam clean build`                | Remove build artifacts.                                                    |
| Cleanup      | `pnpm stam clean db`                   | Drop the selected local MySQL database after confirmation.                 |
| Cleanup      | `pnpm stam clean sso`                  | Stop the local SSO server.                                                 |
| Cleanup      | `pnpm stam clean metabase`             | Stop Metabase and drop its application database after confirmation.        |
| Cleanup      | `pnpm stam clean services`             | Stop shared services.                                                      |
| Cleanup      | `pnpm stam clean all`                  | Clean build artifacts and stop shared services.                            |

The `setup privileged-ports` and `setup caddy` actions accept `--dry-run` to preview
commands and `--yes` to skip confirmation, matching the interactive setup repairs.

The shared `inspectCheckout` and `assertReleaseTag` exports also support
DevOps release-tag validation; tag validation does not require a particular branch.

### Releases

Run `stam release` from a clean Git or colocated JJ checkout of `main`. In JJ, use an empty working commit directly above the bookmark. Local commits ahead of `origin/main` are included; a checkout behind or diverged from the remote is rejected.

```sh
stam release                                 # choose steps and version, then confirm
stam release minor --dry-run                 # inspect without preparing or publishing
stam release patch --skip translations,slack
stam release 2.164.0 --yes                   # no prompts, including for paid translation
stam release --only translations,structures  # prepare local commits without pushing
stam release --resume                        # review unfinished steps
stam release --only npm                      # publish a deferred version
stam release --tag v2.164.0                  # finish a specific public tag
stam release --notes --no-translate          # preview pending notes without AI
stam release --private                       # only structures and version, on private/private
```

Use space to toggle steps. `--skip` and `--only` take a comma-separated list of `translations`, `structures`, `version`, `npm`, `github`, `slack`. Skipping `version` stops a new release after preparation. Skipping `github` also skips Slack unless the release already exists. The wizard asks you to review generated translations before committing, replaces pending `...NextVersion` fields in a separate commit, then versions the root and every public package. It pushes all commits and the annotated tag atomically. Neither configured release remote may already have that version. Private releases do not run translation or publishing steps.

The wizard checks source keys and locale dictionaries without writing files or calling an AI provider. Up-to-date translations are unchecked but can be selected again. If inspection fails, the wizard warns and leaves translations selected. Deselect them to proceed without translating. Explicit `--only` or `--skip translations` bypasses inspection. A failure while actually translating stops the release.

Run `stam release` again after an interruption. Before the tag is pushed, local preparation commits are retained; review any uncommitted changes first. Use `--resume` to finish the existing tag for the root `package.json` version, even after more commits. The wizard checks the Release workflow, GitHub release and Slack announcement receipt. It follows running workflows and can retry failed ones without bumping again. If Slack delivery is unverified on an existing release, explicitly select Slack to send it. GitHub notes require a public tag; Slack requires published notes.

The Release workflow (`.github/workflows/release.yml`) builds the packages and runs `pnpm -r publish` with npm trusted publishing and provenance. Only the public repository publishes, from the `npm` GitHub environment. Deselecting npm records `Stamhoofd-Skip-Npm: true` on the version commit so the tag push defers publishing. A later manual workflow dispatch publishes that tag. If the build needs a code change, fix it and release a patch instead.

All public packages share the root version; private packages keep their own. A test checks that every public package has the root version and a `repository` field. To add a public package, give it a `repository` field, publish it once by hand (npm only accepts a trusted publisher for a package that exists), then run `stam release --trust --package <name>`.

Setting up publishing once:

1. In the GitHub repository settings, create the `npm` environment and limit its deployment branches and tags to `v*` tags. Optionally require a reviewer, or limit who can create `v*` tags with a tag ruleset: anyone who can push such a tag can publish.
2. Publish the packages that are not on npm yet once by hand, after `npm login`. `stam release --trust --dry-run` lists them with the command to run.
3. Run `stam release --trust` while logged in with 2FA to let the Release workflow publish every package. This uses the repository-local npm.
4. Optionally set every package to "Require two-factor authentication and disallow tokens" on npmjs.com; trusted publishing keeps working.

### Translations

During development, write Dutch `$t('Opslaan')` strings and commit them unchanged. Do not manually edit `shared/locales/src/nl.json`. The release wizard prepares translations. To do this separately, run `pnpm stam translate auto`, review and commit the generated changes, then release with `--skip translations`.

The automatic flow runs keys → cleanup → format rewritten source files → machine. The release wizard and translation commands use the same formatters as `stam check format --fix`, scoped to files rewritten by translation. Use `--locale fr --locale en` to select languages, `--provider openai` to choose a provider, or `--no-machine` to prepare keys without AI requests. Each stage is also available under `translate manual`.

The CLI shows spinners for key registration, locale builds, duplicate merging, unused-key removal, and machine translation. Long scans report file/key counts; machine translation reports the namespace, locale, and completed batches. Unused-key cleanup scans sources once for all languages, then cleans translation files; its overall percentage counts completed source and translation files across both phases. Completed steps show concise summaries, and noninteractive terminals receive plain step output. Manual key registration prints the next cleanup command; `auto` and `manual cleanup` already remove unused keys and do not ask you to run cleanup again. AI response bodies stay out of terminal output; prompt/result logs remain under `.development/i18n-uuid`.

`auto` first asks whether to include AI machine translation. Declining runs only keys and cleanup without looking up credentials. When using 1Password, unlock the **DevOps Development** vault before continuing. The command validates the selected locales and provider credentials before changing translation files, explains the flow and potential AI costs, and asks for confirmation. Use `--yes` for noninteractive execution with machine translation, or `--yes --no-machine` for keys and cleanup only. It shows stage progress, stops on failures without rolling back partial changes, and prints the current working-copy diff summary (including any pre-existing edits).

Providers are `openai`, `gemini`, `mistral-large`, and `mistral-small`. The CLI resolves the selected provider's key from the environment (`OPENAI_API_KEY`, `GEMINI_API_KEY`, or `MISTRAL_API_KEY`), then `.development/i18n-uuid/.env`, then 1Password. The 1Password references are `op://DevOps Development/OpenAI/Token`, `op://DevOps Development/Gemini/Token`, and `op://DevOps Development/Mistral/Token`; authenticate the `op` CLI to use them. Both Mistral providers share the same key. Claude is not implemented by this translation library. Help, maintenance, `--no-machine`, and `--fake` need no credentials and do not query 1Password.

Translation imports do not load environment files or open logs. The CLI resolves credentials when a machine translation is requested and passes them to the library. Machine translation writes `prompts.log` and `errors.log` under `.development/i18n-uuid`, regardless of the shell's working directory.

Bare `translate` now shows help. Update scripts that previously ran the pipeline to use `translate auto`. The old `translate keys`, `compress`, and `machine` commands remain available as hidden compatibility commands.

Source migration and review are optional, not part of `auto`:

```bash
pnpm stam translate manual source --changes --dry-run
pnpm stam translate manual source --changes --prompt
pnpm stam translate manual review --dry-run
pnpm stam translate manual review
```

Source migration only wraps text in `$t(...)`; it does not generate keys or call an AI provider. `--commits HEAD~1 --commits HEAD` selects a Git comparison and implies `--changes`. Source previews do not write source files or processing caches and do not prompt. Review only flags nonempty translations identical to their original Dutch text. Accepting an entry writes it to the human-maintained translations; rejecting deletes its machine entry; deferring leaves it unchanged. Review previews do not prompt or write files.

`translate maintenance` shows help for cache clearing, UUID compression, invalid-entry filtering, duplicate machine-translation repair, and legacy comparison generation. These are not additional release steps. Prefer `manual review` over bulk `maintenance filter-invalid` when unchanged wording may be legitimate. The comparison tool writes JSON files to `.development/i18n-uuid/output`; its provider labels currently repeat the same machine translation and do not represent independent provider results.

The translation library no longer has a separate command runner or package scripts for these operations. Use the Stamhoofd CLI; `pnpm stam` builds the library and CLI through Turbo before running a command. Both `translate manual` and `translate maintenance` show help without modifying files when no subcommand is supplied.

### Version Control

`pnpm stam setup` includes repository checks as optional items: missing private repository configuration does not block setup or trigger automatic repairs. Run `pnpm stam setup vcs` separately to configure version control, or add `--dry-run` to preview repairs and `--yes` to approve them.

Setup validates fetch and push URLs for public `origin` (`stamhoofd/stamhoofd`) and private `private` (`stamhoofd/stamhoofd-private`). It creates the local `private` branch if missing, configures its upstream as `private/private`, and sets `branch.private.pushRemote=private`, `branch.main.pushRemote=origin`, and `push.default=current`. It never switches checkout, resets existing branches, or pushes.

Existing JJ repositories also fetch both remotes by default, push to `origin` by default, and track `private@private` and `main@origin` without cross-remote tracking. Git-only checkouts are not initialized as JJ repositories. JJ does not use Git's per-branch push destinations; push explicitly:

```bash
jj git push --bookmark main
jj git push --remote private --bookmark private
```

JJ automatically tracks fetched and newly created bookmarks matching `glob:private*` on the private remote. This includes `private` and names such as `private-andreasbackx/example`; JJ's `*` matches slashes. Origin's existing automatic tracking patterns are preserved but exclude `private*`. Existing feature bookmark tracking is not migrated.

Setup and workspace resolution share VCS detection: when JJ is available and recognizes the repository (or `.jj` exists), JJ is preferred. Otherwise Git is used. Setup reports only which VCS is used; missing JJ is not a blocker, even if `.jj` exists. Repository checks report any problems with the selected VCS.

These defaults are not an access-control boundary. Explicit remote/refspec arguments can override them; the public repository must reject private-prefixed branch creation and updates server-side. A GitHub ruleset can include both `private*` and `private*/**/*` to cover names with and without slashes.

### Development Configuration

Compiled packages use the standard `build:types` task to check production source and produce declarations in `dist-types` with separate `.cache/types.tsbuildinfo` metadata. Source-only packages have no script: Turbo traverses their `^build:types` prerequisites without bundling them. Runtime builds depend on their own declarations and use `.cache/build.tsbuildinfo`, emitting JavaScript and assets into `dist` without declarations. Runtime export paths are unchanged; `types` exports and published file lists include `dist-types`. TypeScript project references, including those in external tooling, must target `tsconfig.types.json` rather than runtime configs. API declaration generation also includes its exported test helpers in a separate test-globals configuration; its explicit E2E preparation emits test JavaScript using `tsconfig.test.build.json` and separate metadata. Locale JSON generation remains part of the runtime build, not declaration preparation.

Turbo owns cross-package build ordering. Runtime compiler projects consume generated declarations through package exports, without recursively rebuilding declaration projects. This also keeps the translation tooling's TypeScript 5.9 metadata separate from the main repository's TypeScript 6 compiler.

All builds use `^build` over the acyclic workspace dependency graph. Internal build-time peers are mirrored in `devDependencies` while retaining their published `peerDependencies`; global type declarations are also declared as build-time dependencies. Turbo does not include peer dependencies alone in `^build`. Source-only frontend packages have no build script: Turbo traverses them as transit nodes to build their prerequisites without bundling them separately. Package-specific task entries replace the default task configuration, so cached entries must keep their own `dependsOn` and `outputs`. The API build is cached, including compiled output, copied assets, and build metadata. Other application builds, Playwright builds, tests and migrations are uncached; development tasks are persistent and uncached.

Shared builds in `stam build`, tests, migrations, and development sessions call the root `build:shared` Turbo graph. Before it, `stam build`, `stam storybook`, tests and migrations compare the dependencies of the workspace packages in `pnpm-lock.yaml` with the copy pnpm installed in `node_modules/.pnpm/lock.yaml`: after a pull that changed dependencies they stop with "Run pnpm install" instead of failing later on an import a bundler cannot resolve. Version bumps of a release do not trigger it. pnpm's own `verifyDepsBeforeRun` stays off in `pnpm-workspace.yaml`: it also stops after those version bumps. The development watcher ignores runtime and declaration outputs, and marks the shared build ready only after success; failed compilations can recover on the next edit. App startup waits for that ready marker. Use `stam dev` instead of the removed `build:shared:watch` script. `stam clean build` removes runtime/declaration outputs and TypeScript metadata without deleting other package caches or the local Turbo cache; use `pnpm run clear:shared && pnpm run build:shared --force` for a fresh compilation.

Development sessions launch the API, renderer, and statistics syncer through the [shared development runner](../../packages/node/application/README.md), and the web app and webshop through the framework executables. `stam` owns app selection and passes its environment, including allocated debugger ports and Stripe values, to each process. Backend compiler/runtime watchers run together; a failed watcher stops its siblings. Use `stam dev` instead of application `dev`/`dev:*` scripts. The docs target prepares its small observability dependency graph and starts Nuxt without waiting for the full shared build.

Application command construction lives in `src/runtime/dev-commands.ts` and `src/workflows/start-dev.ts`. Tool executables, shared watch directories, and frontend environment files resolve from `CliContext.rootDir`; only application-local inputs and outputs depend on the application's working directory. `@stamhoofd/node-dev-tools` owns lifecycle transport and executable adapters, whose TSDoc documents environment and shutdown contracts.

`pnpm stam build` uses those same five executable app owners after the shared build. Dashboard and registration are source packages bundled by web-app. The root backend build explicitly selects API, renderer, backup, redirecter, and statistics syncer. Database migrations invoke the API and statistics-syncer owners serially.

Task orchestration uses pnpm, Turbo, and `stam`. Releases use `stam release` and the Release workflow (see [Releases](#releases)).

The root and `stam check` lint and typecheck commands use Turbo to select all package scripts. Both checks prepare `build:types`, never runtime builds or frontend bundles. Declaration generation validates all compiled production packages, including packages without a separate `typecheck` script. Runtime `build` scripts therefore use `--noCheck`: Turbo always runs `build:types` of the package first. Running a `build` script directly does not report type errors. Backend/shared `typecheck` scripts then validate tests without emitting or repeating a full production check. Frontend source is checked directly, without bundling it: `typecheck:frontend` checks all frontend packages in one program (`frontend/tsconfig.typecheck.json`), because the apps import the source of the shared packages and of each other. Packages that may not use the app globals of `frontend/vue.d.ts`, such as `@stamhoofd/ui`, are also checked on their own. A selection of packages runs their own `typecheck` scripts instead. Each package owns its standard scripts; no package-specific declaration task registry is required.

Use `stam check typecheck mobile` or `stam check lint mobile` for a package in `@stamhoofd`; fully scoped names work too. Repeat `--filter <selector>` for native Turbo selectors, including other scopes, unscoped packages, paths, or dependency selections. Filtering changes only the selected checks, not their declaration prerequisites or cache keys. For example, `stam check lint --filter './backend/shared/*'` checks backend libraries and `stam check typecheck --filter i18n-uuid` checks the translation tooling's production declarations.

Use `stam check lint --fix` to automatically fix lint problems, optionally with a package target or `--filter`. Fix mode forwards `--fix` to the package's linter and disables Turbo caching so source edits are always applied. `stam check format --fix` applies formatting with Oxfmt and ESLint. `stam check all --fix` applies both formatting and lint fixes before typechecking.

Source files have exclusive tool ownership by package: ESLint, or Oxfmt/Oxlint.
The package allowlist and migration instructions are documented in
[the shared Oxlint guide](../oxlint/README.md). Unlisted packages retain ESLint;
formatting does not transfer Vue files to Oxfmt. The mobile Capacitor input and
generated native-dependency record are excluded from formatting because byte-level
hashes participate in native refresh validation.

Formatting runs only ESLint layout rules, with TypeScript project services and worker
threads disabled. It retains each file's normal formatting settings, including Vue
template rules, without running semantic, security, or import-graph checks. Both
check and fix mode fail on remaining formatting warnings or syntax errors. Run
`stam check lint` separately for correctness checks. The isolated content-based cache
in `.cache/eslint-format` is invalidated by configuration and local plugin changes;
it is not shared with type-aware linting. `indent-binary-ops` is disabled because it
conflicts with `indent` on TypeScript unions.

Typecheck scripts use incremental compilation with package-local `.cache/typecheck.tsbuildinfo` metadata. Turbo caches this separately from declaration and runtime metadata, so cache misses after edits can reuse previous compiler work without writing JavaScript or declarations. Cache hits restore missing metadata without starting the compiler. Compiler contexts remain separate for backend and shared production code and tests. The check of the whole frontend includes the test globals; the `typecheck` script of an app does not.

The scriptless `check-inputs` task propagates transitive source fingerprints without running dependency checks. Packages that load `frontend/vue.d.ts` need declarations and source fingerprints from `@stamhoofd/components`. Workspace dependencies normally provide both. If a package loads these Vue globals without a dependency path to components, extend `["//", "@stamhoofd/components"]` in its `turbo.jsonc` so lint and typecheck track them.

Shared TypeScript configurations and ambient declarations are global cache inputs. Frontend packages run ESLint without type information in `lint` and Oxlint for the type-aware rules in `lint:types`; the root lint command and `stam check lint` run both (see [the shared Oxlint guide](../oxlint/README.md) for the limits in Vue files). Lint uses type-aware rules, so it tracks dependency source and declarations too. It additionally fingerprints `eslint-plugin-stamhoofd`, `oxlint-plugin-stamhoofd`, and their dependencies; inherited root, frontend, and backend ESLint configurations are global cache inputs. The root and frontend Oxlint configurations are lint-task inputs, so changing them does not invalidate declaration or runtime builds. Semantic linting does not use a per-file cache because changes to imported types can affect unchanged files. Only successful checks are cached; failures always run again. A failure in any package fails the root command. Direct package scripts bypass Turbo's prerequisites and check cache.

Lint scripts include `--quiet` themselves, keeping the existing repo-wide errors-only behavior consistent with direct package scripts. The root lint command uses Turbo's `--continue=always` so every package runs even after another task fails; the command still exits nonzero if any task fails. Lint fingerprints `NODE_ENV` because it controls environment-sensitive rules. Without `--fix`, the root command does not forward arguments through Turbo, so lint and typechecking share declaration cache keys. To include warnings when debugging a package, run `pnpm --filter <package> exec eslint .` directly.

`shared/cli` owns local development configuration. Backend and frontend development builds load domains, ports, database settings, storage settings, and app environment values from `@stamhoofd/cli`.

The main config contract lives in `src/config/development-config.ts`. Keep local-development settings there first, then consume the resolved config from commands, workflows, Caddy, SSO, Stripe, status output, or app bootstrapping.

Inspect the current config with:

```bash
pnpm stam config explain
pnpm stam config print
pnpm stam config print --env keeo
```

### Instances And Ports

The CLI infers an instance from the workspace, selected environment, and optional overrides.

Useful flags:

- `--env <name>` selects the development environment. The default is `stamhoofd`.
- `--name <name>` overrides the inferred instance name.
- `--verbose` prints extra diagnostics and commands.

Useful environment variables:

- `STAMHOOFD_WORKSPACE_NAME` overrides the workspace name.
- `STAMHOOFD_PRIMARY_INSTANCE=1` forces primary-instance behavior.
- `STAMHOOFD_INSTANCE_PREFIX` overrides the domain prefix.
- `STAMHOOFD_PORT_OFFSET` overrides the deterministic port offset.
- `STAMHOOFD_DOMAIN` overrides the shared local domain, defaulting to `stamhoofd`.
- `MYSQL_PORT` overrides the local MySQL host port, defaulting to `3307`.
- `STAMHOOFD_MYSQL_MODE` (`per-run`, `shared` or `local`) overrides the MySQL mode of this computer (see MySQL mode).
- `STAMHOOFD_LOCAL_MYSQL_PORT`, `STAMHOOFD_LOCAL_MYSQL_USER` and `STAMHOOFD_LOCAL_MYSQL_PASSWORD` override the connection to the MySQL of the `local` mode, defaulting to `3306` and `root` / `root`.
- `STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE` tunes the InnoDB buffer pool size (e.g. `512M`, `1G`) of the MySQL containers and of a local MySQL configured by `stam setup mysql`, defaulting to `4G`.
- `STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_INSTANCES` tunes the InnoDB buffer pool instances of the same servers, defaulting to `4`.
- `STAMHOOFD_MYSQL_SORT_BUFFER_SIZE` tunes the sort buffer size (e.g. `8M`) of the same servers, defaulting to `2M`.
- `METABASE_PORT` overrides the local Metabase host port, defaulting to `3030`.
- `METABASE_ADMIN_EMAIL` and `METABASE_ADMIN_PASSWORD` override the Metabase admin account the CLI signs in with, for an instance that was set up by hand (see Local Metabase).
- `PUBLIC_IP`: Publish DNS records to your computers public IP address, and make Caddy listen on 0.0.0.0 instead of localhost. Useful for testing on local devices. E.g. `PUBLIC_IP=192.168.1.7 stam services restart` `PUBLIC_IP=192.168.1.7 stam dev all` See Testing On A Phone Or Another Device for the device-side setup.

The primary `stamhoofd` instance uses base ports. With Git, the primary instance is the first worktree in `git worktree list --porcelain`. With jj, it is the `default` workspace, falling back to the first workspace when `default` is absent. Shared service configuration and route manifests live in that primary workspace. Other worktrees and workspaces get deterministic offsets based on the workspace name so multiple workspaces can run on the same machine without changing databases when branches change.

When needing a heavy duty MySQL instance to test migrations, you can restart MySQL using:

```
STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_INSTANCES=10 \
STAMHOOFD_MYSQL_SORT_BUFFER_SIZE=64M \
STAMHOOFD_MYSQL_INNODB_BUFFER_POOL_SIZE=16G \
stam services restart
```

### Testing On A Phone Or Another Device

Start the stack with `PUBLIC_IP` set to the IP of your machine on the local network, on both
commands:

```
PUBLIC_IP=192.168.1.7 stam services restart
PUBLIC_IP=192.168.1.7 stam dev all
```

CoreDNS then answers the whole `.stamhoofd` zone with that address and forwards everything else, and
Caddy and the shared services listen on `0.0.0.0` instead of localhost.

This only works on macOS. On Linux, Caddy runs in host network mode on `127.0.0.1` and CoreDNS
listens on port 1053, so a device on the network can reach neither.

On the device:

- Point its DNS at your machine. Android has no DNS-only field, so switch the Wi-Fi network to a
  static IP and use your machine's IP as DNS 1. Leave DNS 2 empty: a public resolver there can be
  picked for a query and never resolves `.stamhoofd`. Make sure Private DNS is off, because
  DNS-over-TLS to a provider bypasses CoreDNS.
- Install the Caddy root CA from `~/Library/Application Support/Caddy/pki/authorities/local/root.crt`,
  or every request fails on an untrusted certificate. Android
  only installs a CA through Settings, not by opening the file. Firefox for Android ignores the
  system CA store entirely and needs an exception accepted per host, including the API and files
  domains, because `fetch` cannot prompt for one.
- On Android 16 and later, grant the browser the **Local network devices** permission under
  Settings > Apps > `<browser>` > Permissions. Without it Chrome fails every connection to a LAN
  address at the socket with `ERR_LOCAL_NETWORK_PERMISSION_MISSING`, retries, and reports
  `ERR_TOO_MANY_RETRIES`. Nothing leaves the device, so a packet capture on the host stays empty and
  it looks like a DNS or network fault; `chrome://net-export` on the device names the real cause.

The IP usually comes from DHCP, so after a reconnect check it again (`ipconfig getifaddr en0`) and
restart with the new value.

### Shared Services

Shared services run as Docker containers:

- MySQL: `stamhoofd-mysql`
- MailDev: `stamhoofd-maildev`
- RustFS: `stamhoofd-rustfs`
- CoreDNS: `stamhoofd-coredns`
- Caddy: `stamhoofd-caddy`

Metabase (`stamhoofd-metabase`) is not part of that baseline: it is a JVM service that costs a lot of
memory and start-up time, so it runs on demand through `stam platform-report start` (see Local
platform report).

The setup is intentionally different where Docker behaves differently:

- Linux runs Caddy on unprivileged ports `8080/8443` and uses `sudo iptables` redirects from `80/443`.
- Linux configures split DNS through `systemd-resolved`, pointing `.stamhoofd` to CoreDNS on `127.0.0.1:1053`.
- macOS uses Docker Desktop bridge networking for Caddy, publishes `80/443` directly, and proxies back to host app ports through `host.docker.internal`.
- macOS configures `/etc/resolver/stamhoofd` with `nameserver 127.0.0.1`, so only the `stamhoofd` resolver domain and its subdomains use local CoreDNS on port `53`.
- MySQL listens on host port `3307` by default and still uses container port `3306`.

Start and inspect them with:

```bash
pnpm stam services up
pnpm stam services status
pnpm stam services logs
```

Stop them with:

```bash
pnpm stam services down
```

#### MySQL mode

Where MySQL runs is a setting per computer, shared by every worktree. It decides which MySQL
development, unit tests and e2e tests use:

| Mode      | MySQL                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `per-run` | Default, and what CI uses. Development uses `stamhoofd-mysql`; every test run starts a container of its own per worktree and test kind (unit and e2e). |
| `shared`  | Development and the tests of every worktree use `stamhoofd-mysql`. Worktrees are isolated by database name instead of by container.                    |
| `local`   | A MySQL you run on this machine, for example `brew install mysql@8.4 && brew services start mysql@8.4`. No MySQL container at all.                     |

Every test container has its own 4 GB InnoDB buffer pool, so `per-run` uses a lot of memory when
several worktrees run tests at the same time. `shared` is the recommended mode on macOS.

`stam setup` asks for the mode once, when none is set. Change it later with:

```bash
pnpm stam setup mysql
```

The choice is stored in `~/.config/stamhoofd/cli.json` (or below `XDG_CONFIG_HOME`), outside the
repository, so it survives `pnpm clear`. Only you can read the file (mode `600`), as it can hold the
password of a local MySQL:

```json
{ "mysql": { "mode": "local", "port": 3306, "user": "root", "password": "root" } }
```

`STAMHOOFD_MYSQL_MODE` overrides the file, and `--mysql <mode>` on `stam test`, `stam test e2e` and
`stam test all` overrides both for one run.

Every MySQL container (`stamhoofd-mysql` and the test containers) starts with the same server
settings: binary logging off, `innodb_flush_log_at_trx_commit=2`, and the buffer sizes of the
`STAMHOOFD_MYSQL_*` variables above. A
container that is already running keeps the settings it was started with. `stam services status` and
`stam setup` say so when `stamhoofd-mysql` still has binary logging on, a smaller buffer pool, or a
disk sync per commit; `stam services restart` recreates it with the current settings. After it
creates a MySQL container, the CLI deletes the binary logs (`binlog.*`) that an older container left
in its data volume.

`stam dev` stops the shared services it started when it ends, except `stamhoofd-mysql`: tests of
other worktrees can use it in any mode (`--mysql shared`). `stam services down` stops it. In the
`shared` mode, `stam db backup` and `stam db restore` warn that they stop it for every worktree.

In the `local` mode the CLI never starts or stops MySQL. `stam services up` and `stam dev` only check
that it listens, and fail with instructions when it does not. Development connects with the
configured port and credentials. `stam db backup` and `stam db restore` copy the data volume of the
MySQL container and do not work in this mode, and neither does Metabase (`stam platform-report`),
which keeps its data on that container.

`stam setup mysql` gives a local MySQL the same settings as the containers. For a Homebrew MySQL
(recognised by its base directory, such as `/opt/homebrew/Cellar/mysql@8.4/…`) it asks, then writes
them between `# BEGIN stamhoofd` and `# END stamhoofd` lines at the end of the `[mysqld]` section of
`$(brew --prefix)/etc/my.cnf` (replacing that block on a later run and leaving the rest of the file
alone), deletes the existing binary logs (`RESET BINARY LOGS AND GTIDS`) and runs
`brew services restart <formula>`. It prints this plan first; pass `--yes` to skip the question and
`--dry-run` to only print it. For any other MySQL it prints the lines to add and leaves the file
alone. `stam setup` lists the settings under **Optional**, and `stam test`, `stam test e2e` and
`stam dev` print a warning while the local MySQL still has binary logging on or a smaller buffer pool.

The CLI reaches a local MySQL through the `mysql2` driver, so the MySQL client tools are only needed
by `stam db shell` (`mysql`) and `stam db copy` / `stam db move` (`mysql` and `mysqldump`). Homebrew
installs `mysql@8.4` keg-only: for those commands, add `$(brew --prefix mysql@8.4)/bin` to your
`PATH`. The password goes to them through `MYSQL_PWD`, not on the command line.

### Local SSO

Use `pnpm stam sso config` to print the issuer, client credentials, test user, and example command.

Start Keycloak with the redirect URI copied from the app:

```bash
pnpm stam sso start "https://<organization-id>.api.stamhoofd/openid/callback"
```

The command imports a local realm with the printed client and test user.

The same server imports a second realm, `belcotax`, that stands in for the login of FOD Financiën when connecting to Belcotax, with legal representatives of FOD's test companies (printed by `pnpm stam sso config`). The development API uses it by default, together with a mock of the Belcotax API. To only use that realm, start the server without a redirect URI: `pnpm stam sso start --background`.

The development API connects to FOD's acceptance environment instead when two conditions hold: you work in the main worktree (FOD only accepts its redirect URI, `https://api.stamhoofd/oauth/belcotax`), and you can read both `op://DevOps Development/Belcotax/client_id` and `op://Localhost/Belcotax/private_key` in 1Password (not every internal contributor can; without a `.internal-contributor` file it is not tried). Every environment uses the same client ID at FOD but signs with its own private key. FOD checks the key on `https://api.staging.stamhoofd.app/belcotax/jwks`, which publishes the public keys of all environments, the local one included (DevOps creates the local key with `pnpm stam devops belcotax generate-key --vault Localhost`). Reading only one of the two fails at startup. In every other case the local realm is used.

`pnpm stam test e2e` starts a second Keycloak from the same `SsoService`, on its own container, port (6400) and host (`playwright-sso.stamhoofd`), with a realm that allows the `/openid/callback` of every Playwright worker. Its Belcotax realm has a copy of every representative per worker (`vertegenwoordiger+worker0@example.com`, …): Keycloak fails a login when the same user gives consent twice at once. It is started and stopped by the Playwright global setup, so it never restarts the server you started for manual testing. Like the other e2e services it binds a fixed port, so only one e2e run can be up at a time.

### Local platform report

The ledenstatistieken read off a **platform statistics database** that a syncer keeps in step with
the administration, and are drawn by a local Metabase that only costs memory while you use it. One
command brings up all three:

```bash
pnpm stam platform-report start
```

It starts the shared services if needed, reloads Caddy, migrates the statistics database of the
environment, starts Metabase and waits until it answers `/api/health` (the first start migrates its
application database and takes a few minutes), registers the statistics database as a data source,
writes the report, and then runs the syncer until you stop it with Ctrl+C. No wizard, no manual data
source, no separate migrate step.

Metabase keeps running after Ctrl+C, so the dashboards stay readable while nothing syncs. Stop it
with `stam platform-report stop`.

The syncer is the same service `stam dev backend` runs, so there is no need for this command while a
development session is up: in development it syncs on every cron tick.

While working on the report itself, rewrite its questions and dashboards without restarting anything:

```bash
pnpm stam platform-report dashboards --env keeo
```

#### Platform statistics per environment

Each environment reports on its own **platform statistics database**, so a dashboard built against
Keeo never reads Ravot numbers. `stam platform-report start` creates and migrates that database, and
registers it as a data source named after the environment:

| Command                                  | MySQL database           |
| ---------------------------------------- | ------------------------ |
| `stam platform-report start`             | `statistics-development` |
| `stam platform-report start --env keeo`  | `statistics-keeo`        |
| `stam platform-report start --env ravot` | `statistics-ravot`       |
| `stam platform-report start --env jambo` | `statistics-jamboree`    |

The names come from `databases.platformStatistics` in `src/config/development-config.ts`, which
follows the same rules as the main development database: environments keep their historical label
(`stamhoofd` → `development`, `jambo` → `jamboree`), and a secondary instance suffixes its own name so
worktrees never share data.

The **tables** in that database belong to `backend/app/statistics-syncer`, which keeps a migration
history of its own. `stam platform-report start` runs those migrations before it registers the data
source, because Metabase caches the schema it found and only refreshes on its own schedule: a
database registered while it was still empty keeps showing no tables. Every run asks Metabase to
re-read the schema, and warns when the database has no tables. `stam db migrate` runs the same
migrations along with the ones of the main database.

Every run also tidies up the instance: it drops Metabase's demo database (new containers never create
one) and hides the `migrations` table of the data source it configured, which is schema history
rather than something to report on. The tables listed in `metabaseHiddenTables` are the ones hidden.

One Metabase serves every environment, and shows one report: `Ledenstatistieken`, holding the
platform that was written last. Starting `--env keeo` points the questions in that collection at
keeo's data source, so there is never a second report to pick the wrong platform from, and nothing
carries an environment in its name. Switching back is the same command with another `--env`.

The **data sources** stay registered, all of them, one per environment. An already registered data
source is left untouched, so edits made in the UI survive. Print the settings of an environment with
`stam platform-report config --env keeo`.

#### Login

The CLI completes the setup wizard itself and owns the admin account, so it can keep configuring the
instance later. `stam platform-report config` prints the credentials.

If you set Metabase up by hand with your own account, the CLI cannot sign in. Either point it at your
account with `METABASE_ADMIN_EMAIL` and `METABASE_ADMIN_PASSWORD`, or start over with
`stam clean metabase`.

#### Storage

Metabase keeps its own questions, dashboards and users in an **application database**, which gets its
own `stamhoofd-metabase` database on the shared MySQL container rather than the embedded H2 database
Metabase defaults to. H2 is unsupported for anything but a throwaway trial and cannot be migrated in
place later, so local and server setups both use a real database.

Reset Metabase (drops all local questions and dashboards, keeps the statistics data) with:

```bash
pnpm stam clean metabase
```

`METABASE_PORT` overrides the host port, which defaults to `3030`.

### Tests

Build, lint, typecheck and test commands show descriptive operations and timings by
default. Subprocess output is retained privately and replayed only on failure;
successful warnings/debug logs and cached Turbo task logs stay hidden. `--verbose`
streams commands and diagnostics immediately. `--quiet` hides normal progress but
still shows failure diagnostics. Interactive Playwright UI mode remains streamed.

Test reporters send versioned NDJSON snapshots over a private, per-run Unix socket,
separate from stdout/stderr. Local terminals show live completed-test counts;
totals are shown only when known. Vitest discovers tests while running, so its live
count has no denominator. Final summaries include passed, failed, skipped, todo,
flaky and pending counts when nonzero. Retries never count as additional tests.
Missing events fall back to operation name and elapsed time; exit status, not
telemetry, determines success. No tool console output is parsed for progress.

Noninteractive output shows operation start/completion lines without repeated
counter updates. CI jobs invoking Turbo directly use its failure-only task output
and show Turbo's task summary. Vitest suppresses passing-test console logs even
when a different test fails. Existing JSON timing reports, coverage files and
Playwright blob reports/traces remain available. Successful coverage console
tables, like other subprocess output, require `--verbose`.

`pnpm stam test errors` and `pnpm stam test encoding` run the common library suites without MySQL.
Networking uses `pnpm stam test common-networking`; `networking` selects the frontend service.
`pnpm stam test database` runs the database library with managed MySQL and its fixture migrations.
`pnpm stam test logging` runs the backend memory-monitoring tests without MySQL.
`pnpm stam test navigation` runs both the navigation node tests and Chromium browser tests.
The integrated libraries are standalone, published packages under `packages/common`,
`packages/node`, and `packages/browser`.

`pnpm stam test` runs `build:shared` first and only prepares MySQL when a selected package needs one. Which MySQL depends on the [MySQL mode](#mysql-mode):

- `per-run`: a MySQL container that runs off a data volume that persists between runs (so the data dir + migrations are reused, mapped `DB_PORT`), and is shut down after the run. Both the container and volume are namespaced per worktree so runs don't collide.
- `shared` and `local`: the shared container or your local MySQL, which keep running afterwards. Each worktree uses its own databases: `stamhoofd-tests` and `statistics-tests` in the primary worktree, `stamhoofd-tests-<instance>` and `statistics-tests-<instance>` in the others. `stam test` passes them to the tests as `STAMHOOFD_TEST_DB_DATABASE` and `STAMHOOFD_TEST_STATISTICS_DB_DATABASE` (plus `STAMHOOFD_TEST_DB_USER` / `STAMHOOFD_TEST_DB_PASS` for a local MySQL); without them the tests keep the defaults of `shared/test-utils`.

Every CLI-managed MySQL container, including the shared development container `stamhoofd-mysql`, disables binary logging and uses `innodb_flush_log_at_trx_commit=2` to avoid syncing every write to disk. Transactions, redo recovery, constraints, and collations are unchanged, but a host failure can lose recent writes, also in the development database: use `stam db backup` for data you want to keep. Test data is rebuildable; use `--clear` if necessary. A local MySQL keeps its own settings until `stam setup mysql` applies these (see [MySQL mode](#mysql-mode)).

```bash
pnpm stam test unit                                 # every unit package (excludes Playwright)
pnpm stam test coverage                             # package coverage with the same isolated MySQL lifecycle
pnpm stam test api                                  # one package (api, models, vies, sql, statistics-syncer, backup, filters, structures, signed-pdf, renderer, redirecter, queues, utility, sgv, object-differ, eslint, vite-config, metabase, i18n-uuid, cli, ui, web-environment, components, networking, sgv-frontend, pdf-viewer, node-endpoints)
pnpm stam test api --coverage                       # collect coverage for one package
pnpm stam test unit SomeFile                         # filter by filename across all packages
pnpm stam test structures bundle-discounts           # package + filename filter
pnpm stam test structures -t 'partial test name'     # package + test-name filter (passed to vitest -t)
pnpm stam test api --skip-build                      # skip the automatic build:shared step
pnpm stam test api --shard 1/2                        # one API shard, on a separate machine/worktree
pnpm stam test api --json-report /reports/api.json    # keep console output and write per-file timings
pnpm stam test api --clear                           # reset the test databases before running
pnpm stam test api --mysql shared                    # use the shared stamhoofd-mysql container for this run
pnpm stam test components ImageComponent             # frontend browser tests (vitest browser mode)
pnpm stam test components seatingPlanSnapshots -u    # approve the new screenshots of the seating plans
pnpm stam test platform                              # browser/native platform metadata
pnpm stam test session                               # session infrastructure
pnpm stam test notifications                         # shared toast service
pnpm stam test application                           # login and session coordination
```

`ui`, `web-environment`, `components`, `networking`, `sgv-frontend`, and `pdf-viewer` run in vitest browser mode and need a Playwright Chromium (`pnpm exec playwright install chromium`); they are part of `stam test unit` too.

Use `stam test unit` and `stam test coverage` directly. Coverage runs serially and is uncached.

Test commands do not run a separate typecheck step. Use `stam check typecheck` to check types, including test files; `stam check all` includes that check. The automatic shared build still checks the production code it compiles.

Frontend browser tests use port 53315 plus the worktree's instance offset. If a custom offset leaves fewer than 100 valid ports starting there, tests start at 53315. If another run is using that port, Vite tries the next available port.

To check concurrent runs, run `STAMHOOFD_PORT_OFFSET=1200 stam test components` in two worktrees at the same time. While both browser servers are running, check that they listen on different ports (normally 54515 and 54516). Both runs should complete without a port conflict.

Unit `--shard <index>/<total>` splits test files while preserving each package's worker limit. Run shards on separate machines or worktrees: shards in the same worktree share the test database. `--json-report <path>` requires a single package and resolves relative paths from that package.

CI runs the API across two machines, uploads these reports for timing comparisons, and runs the other backend apps once. The CLI owns MySQL and uses the workflow's pinned `CI_MYSQL_IMAGE`. The aggregate `Backend App Tests` check fails if either shard fails. The separate Typecheck job checks test types.

Use `STAMHOOFD_TEST_PROFILE=1 pnpm stam test api <filename>` to print the slowest imports. Vitest's `setup` timing measures setup-file imports/evaluation; database cleanup, initialization, and teardown hooks are counted under `tests`. Profiling is opt-in and does not change isolation or database cleanup.

The API setup has an explicit allowlist of database-free tests in `backend/app/api/tests/vitest.setup.ts`. They keep isolated modules, UTC, network blocking, real translations, and queue draining, without importing application startup or clearing database tables. Every other file keeps the full integration setup. Only extend the allowlist after checking the exercised paths do not use persistence or initialized application services.

API global setup prepares the real locale entries once. Each test file reconstructs fresh locale maps instead of importing and flattening the JSON files again. Explicit calls to the production locale loader still behave normally.

Run Playwright tests with:

```bash
pnpm stam test e2e                                   # full build + suite
pnpm stam test e2e --ui                              # run with interactive UI to view and pause tests
pnpm stam test e2e --grep @tag                       # only tests matching a name/tag (playwright --grep)
pnpm stam test e2e --grep @tag --skip-build          # skip build:shared + API/frontend rebuild (only test files changed)
```

Like the unit runs, the e2e command keeps its databases between runs (so migrated worker databases are reused). In the `per-run` mode it keeps a data volume and shuts the container down afterward. Reset the persistent e2e databases with:

```bash
pnpm stam test e2e --clear
```

Use `--workers <number>` to override Playwright's default worker count for a run.
Use `--extra` to include tests tagged `@extra`, or `--extra --grep @extra` to run only those. Every other run skips them, also in CI. Use the tag for slow tests that mostly overlap with cheaper tests, or whose failure has little impact. In phone tests (`*.phone.spec.ts`), `@extra-chromium` and `@extra-webkit` skip the test in that browser only. Android tests (`*.android.spec.ts`) only run when `PLAYWRIGHT_ANDROID_BROWSER` is set, and iOS tests (`*.ios.spec.ts`) when `PLAYWRIGHT_IOS_DEVICE` is set. The tests of our own app (`*.android-app.spec.ts` and `*.ios-app.spec.ts`) also need `PLAYWRIGHT_ANDROID_APP` or `PLAYWRIGHT_IOS_APP`, see the [Playwright README](../../tests/playwright/README.md#android-and-ios-tests-real-keyboard).

Desktop tests run with `prefers-reduced-motion`, so without animations. Set `PLAYWRIGHT_ANIMATIONS=1` to run them with animations.

Once a week, CI runs all tests on `main`, including `@extra` and with animations, and notifies the whole Slack channel when one fails (see `schedule` in [ci.yml](../../.github/workflows/ci.yml)). Start such a run by hand with `gh workflow run ci.yml --ref <branch>`; it does not post to Slack.

Database names and successful migration messages are hidden by default, locally and in CI. Pass `--verbose` to show them. Migration failures always show the error and captured migration output. `--quiet` keeps the existing reduced-output mode; it cannot be combined with `--verbose`. Test progress and results remain visible by default.

Use `--shard <index>/<total>` to run one part of the suite on a separate machine, for example `pnpm stam test e2e --shard 1/4 --workers 2`. Shard indices start at 1. Locally, prefer a single run with `--workers 4` or another explicit worker count; multiple shards in the same checkout share report paths and other run resources. The local default remains half the available logical CPUs, with a minimum of one worker.

In the `shared` and `local` modes, `--clear` drops the databases of this worktree instead of a data volume (the e2e worker databases are dropped by the Playwright global setup).

The worker databases are named `stamhoofd-playwright[-<instance>]-<slot>`, after the slot a worker runs on. Since a run reserves a block of slots no other run on this machine uses, several runs can share one MySQL server without sharing a database.

`stam check all` runs format, lint, and typecheck in order, even if an earlier check fails. It exits nonzero if any check fails. To run the unit and E2E tests after the static checks pass:

```bash
pnpm stam check all && pnpm stam test all
```

## For CLI Maintainers

The sections below are for contributors working on `shared/cli` itself rather than only using the CLI.

### CLI Design Guidelines

Follow the [Command Line Interface Guidelines](https://clig.dev/) when designing
commands, flags, progress output, errors, and interactive behavior. Prefer readable,
actionable diagnostics; respect verbosity and non-interactive environments; keep
machine-readable output separate from progress; and avoid reporting failures twice.
Use the shared output helpers so live progress and subprocess output coexist.

### Architecture Overview

`shared/cli` is organized around a small set of responsibilities:

- `src/commands/`: oclif command entrypoints that parse flags and dispatch work.
- `src/workflows/`: multi-step flows such as machine setup or starting a full development session.
- `src/services/`: shared Docker service abstractions, service definitions, and service orchestration.
- `src/config/`: development configuration and generated infrastructure config such as Caddy routing.
- `src/context/`: workspace, instance, and port resolution.
- `src/runtime/`: process execution, output rendering, manifests, help rendering, and external CLI helpers.

The intended flow is:

1. Commands parse user input.
2. Commands create a `CliContext`.
3. Commands call workflows, runtime helpers, or services.
4. Workflows orchestrate long-running behavior, service startup, manifests, and output.
5. Services encapsulate Docker-specific behavior.

Try to keep that direction intact. Commands should stay thin, workflows should own coordination, and runtime utilities should stay generic enough to be reused from multiple commands.

### Runtime Concepts

Some runtime concepts show up across many commands and are worth understanding before changing behavior.

#### Instance Inference

The CLI computes a `CliContext` from:

- the repository root
- the selected environment
- the workspace name
- optional overrides such as `--name` or environment variables

That context decides the instance name, domain prefix, whether the instance is considered primary, and the port offset used by local apps.

#### Port Allocation

Base ports come from `src/context/ports.ts`.

For secondary instances, `src/context/instance.ts` and `src/context/port-allocation.ts` assign deterministic offsets so multiple clones of the repository can run at once. If a computed range is occupied, the CLI steps to the next bucket until it finds a free range or fails with a clear error.

#### Manifests

The CLI writes JSON manifests under `.development/cli/generated` to describe what is currently running.

- instance manifests let `stam status` and Caddy discover active local instances
- the shared services manifest records that shared infrastructure was started

When changing startup or shutdown behavior, keep manifest creation and cleanup in sync or the CLI will show stale instances or stale routes.

#### Output Flow

Long-running commands do not write directly to `console.log` unless they intentionally bypass the CLI output system. Instead they use runtime helpers so status lines, live output, tables, and command logging can coexist without corrupting terminal output.

When changing interactive output, check `src/runtime/live-output.ts`, `src/runtime/output-target.ts`, and `src/runtime/ux.ts` together.

### Service Model

Shared infrastructure is modeled through `ServiceDefinition` in `src/services/service.ts`.

The common patterns are:

- `DockerService`: base class for services that start through `docker run`
- `SharedDockerService`: convenience base for shared services without per-command options
- `manager.ts`: orchestration for status, start, stop, restart, log tailing, and interactive tables
- `registry.ts`: the ordered list of shared services used by the CLI

The normal lifecycle is:

1. Read current status.
2. Optionally prepare files or derived config.
3. Decide whether an existing container can be reused.
4. Stop the old container if needed.
5. Run setup hooks.
6. Start the container.
7. Run post-start hooks.
8. Return any environment variables needed by callers.

When adding a service, keep Docker-specific behavior inside the service class instead of spreading it across commands or workflows.

As a rule of thumb:

- add a new service definition in `src/services/definitions/`
- register it in `src/services/registry.ts` if it is part of the shared baseline
- use `startServicesInteractive` or `restartServicesInteractive` when the command should show progress for multiple services
- use `startServices` or `stopServices` when the caller already controls user-facing output

### Development Config Contract

`src/config/development-config.ts` is the main contract exported by `@stamhoofd/cli` for the rest of the monorepo.

It is responsible for resolving:

- local domains
- port numbers
- backend environment variables
- frontend and backend app environment objects
- environment-specific presets such as platform name or user mode

Prefer putting local-development defaults there first and reading the resolved config elsewhere instead of re-deriving values in commands, services, app bootstrapping, or generated infrastructure config.

Good candidates for this file:

- anything that should stay consistent across app startup, status output, Caddy routing, and service helpers
- environment-specific local development behavior
- values consumed by backend or frontend dev builds through `@stamhoofd/cli`

Bad candidates for this file:

- one-off command-only formatting
- transient workflow state
- Docker lifecycle logic
- generic runtime helpers that are unrelated to development configuration

### Working On The CLI

`pnpm stam` checks the CLI and its build dependencies through Turbo before launching. Unchanged builds use the local cache; source changes trigger rebuilding and missing outputs are restored from cache. The optional DevOps CLI is included when `devops/tsconfig.cli.json` exists:

Successful bootstrap builds are silent; failed builds print diagnostics to stderr. Use `pnpm --silent stam` to also suppress pnpm's script-command echo.

```bash
pnpm stam --help
```

If the separate `devops/` repository has a populated oclif command directory, `pnpm stam devops` loads its commands. An absent or empty checkout does not add the topic. The installed `stam` shell wrapper finds the enclosing clone or worktree by its `stamhoofd/stamhoofd` GitHub remote (SSH or HTTPS, under any remote name) and delegates to `pnpm --silent run stam`. It also finds the parent checkout when invoked inside the nested DevOps repository. DevOps command implementations and their documentation live in `devops/`; the main CLI only discovers the optional plugin.
Run `pnpm stam setup shortcut` again to refresh `/usr/local/bin/stam` and clean up any remaining legacy shell function blocks. `--dry-run` previews the installation and cleanup.

For CLI-only changes, run:

```bash
pnpm --dir shared/cli --silent run build
pnpm --dir shared/cli --silent run lint
pnpm --dir shared/cli --silent run test
```

Translation commands call the `i18n-uuid` library in `.development/i18n-uuid`. `pnpm stam` and `build:shared` build it before `shared/cli` through Turbo's dependency graph.

CLI tests live next to source files as `*.test.ts`.

After changing CLI behavior, validate at least the package-local checks:

```bash
pnpm --dir shared/cli --silent run test
pnpm --dir shared/cli --silent run build
```

For command-surface changes, it is also useful to compare the generated help output with the README:

```bash
pnpm stam --help
pnpm stam services --help
pnpm stam clean --help
```

## Troubleshooting

Use `pnpm stam setup` first. It checks Node, pnpm, Docker, Caddy, DNS, and certificate trust.

- **The active Node.js version differs from `.nvmrc`**

    Run `source .development/install-node.sh`. The script uses [fnm](https://github.com/Schniz/fnm) or [nvm](https://github.com/nvm-sh/nvm), whichever is available. `stam status` also reports this mismatch, and `stam dev` will stop before starting processes with the wrong version.

If that does not tell you enough, use the first matching case below.

- pnpm is missing or its version differs from the root `packageManager` pin:
  Run `stam setup pnpm`, or run `corepack enable` followed by `corepack install` if the CLI alias is unavailable.
- DNS names like `dashboard.stamhoofd` do not resolve:
  Run `pnpm stam setup dns`, then retry `pnpm stam setup`.
- `pnpm stam setup` reports missing privileged port redirects on Linux:
  Let the setup command apply the recommended `sudo iptables` rules, then retry.
- HTTPS works badly or the browser does not trust local certificates:
  Run `pnpm stam setup cert`, then retry `pnpm stam setup`.
- Docker commands fail or services do not start:
  Start Docker, retry the command, and use `pnpm stam services status` to confirm which service is still down.
- Caddy fails to reload or URLs do not open locally:
  Check `pnpm stam services status`, then try `pnpm stam services restart`.
- URLs, instance names, or ports look wrong:
  Run `pnpm stam status`, `pnpm stam config explain`, and check whether `--env`, `--name`, or environment variables such as `STAMHOOFD_WORKSPACE_NAME` are overriding the inferred instance.
- Two workspaces conflict on ports:
  Check whether `STAMHOOFD_PORT_OFFSET` is forcing the same offset in multiple clones. Otherwise rerun the command and let automatic port allocation pick another bucket.
- Local database state is broken:
  Use `pnpm stam clean db` for the selected instance or `pnpm stam clean all` if generated state is broadly stale.
- Docker runs out of memory while several worktrees run tests:
  Switch to the `shared` or `local` MySQL mode with `pnpm stam setup mysql` (see MySQL mode).
- `stam` reports that no MySQL is listening in the `local` MySQL mode:
  Start it (`brew services start mysql@8.4`), or switch mode with `pnpm stam setup mysql`.
- Shared services state is broken:
  Use `pnpm stam services restart`, or `pnpm stam clean services` if volumes or generated service files need to be cleared manually.
- SSO redirect or Keycloak issues appear locally:
  Re-run `pnpm stam sso config`, make sure the redirect URI still ends in `/openid/callback`, then restart SSO with `pnpm stam sso start "<redirect-uri>"`.
- Stale build or type errors keep appearing after code changes:
  Run `pnpm run build:shared`, then retry the CLI command or app startup flow.
