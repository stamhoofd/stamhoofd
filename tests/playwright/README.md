# Stamhoofd Playwright tests

Playwright tests for Stamhoofd.

## Execution lifecycle

Run tests through `pnpm stam test e2e` from the repository root (or `stam test e2e` with the shortcut installed). See the [CLI test reference](../../shared/cli/README.md#tests) for filters, build skipping, and database options.

The CLI and Playwright global setup own shared builds, the API build, migrations, Caddy, SSO, worker databases, and the runner lifecycle. Frontend bundles use an uncached Turbo task filtered to `@stamhoofd/web-app` and `@stamhoofd/webshop` for `build:playwright`. Do not build or invoke Playwright manually.

API startup clears each worker database once, including the initial organization-index rebuild. Every test group still resets its database and login state; fully parallel groups do not share fixture data.

Use `--grep @tag` to select tests, and add `--skip-build` only when the application build is still current (for example, only test files changed since the last run). Use `--mysql <per-run|shared|local>` to override where MySQL runs for one run; see [databases](#databases).

Database names and successful migration logs are hidden by default, including on CI. Use `stam test e2e --verbose` to show them (`PLAYWRIGHT_VERBOSE=1` when CI invokes the package directly). Failures show their errors and captured migration output. This does not change manual or production migration logging.

Normal runs use the compact dot reporter; verbose runs use the line reporter.
The additional progress reporter publishes counters through `@stamhoofd/cli/test-events`
when started by `stam`, without mixing protocol records into console output. Retries
are counted once and final summaries distinguish flaky tests from failures. Direct
CI runs retain the console summary and blob reporter without requiring a receiver.

On environment problems such as DNS failures, SSL errors, or blank pages, stop and ask for help rather than provisioning alternative test infrastructure.

In CI, `shared/cli/bin/ci-mysql.mjs` starts pulling and provisioning the pinned MySQL image immediately after checkout, alongside dependency installation and app setup. The workflow waits for an authenticated TCP query before running Playwright. The GitHub-hosted runner is discarded at job completion, so MySQL needs no explicit cleanup. The job summary reports total provisioning time and the remaining wait; the `playwright-mysql-startup-<shard>` artifact contains startup logs and status. This bootstrap uses only Node built-ins because dependencies and the compiled CLI are not available yet. Local test database ownership is unchanged.

## Animations

Desktop tests run with `prefers-reduced-motion: reduce`: a click waits until its target stops moving, so animations took about a third of the test time. The phone tests (`*.phone.spec.ts`) keep them, and the weekly run in CI runs every test with them.

- Reproduce a failure of the weekly run with `PLAYWRIGHT_ANIMATIONS=1 pnpm stam test e2e --extra --grep "<test>"`.
- Call `page.emulateMedia({ reducedMotion: 'no-preference' })` in a test that is about an animation.

## CI reports

GitHub Actions runs six shards with two workers per shard. The `Build Playwright tests` job compiles the API, the frontends and the tests once for all shards. It also divides the test files over the shards with `shared/cli/bin/ci-playwright-shards.mjs`, based on how long each file took in earlier runs. A file always runs in one shard, so split a file that takes much longer than the others. The phone tests share one shard, because only they need WebKit. Each runner owns its MySQL, Caddy, DNS, and SSO services. The aggregate `Playwright Tests` check fails if any shard fails or a shard report is missing; other shards continue so their results are still available.

CI produces a mergeable Playwright blob report alongside the console output, and only merges the reports when a shard fails. Each shard must upload its blob report and failure attachments under unique artifact names. Download the blobs into `tests/playwright/blob-report`, then run `pnpm --dir tests/playwright run merge-reports` to produce a combined HTML report and `playwright-report/results.json`. This command only merges reports; it does not start tests or application services.

Keep downloaded failure artifacts in separate subdirectories under `tests/playwright/test-results`. The trace publisher searches recursively, so one aggregation job can publish all trace links and post a single PR comment without shards overwriting each other's output.

## Todo

Set a fixed time. The tests should be predictable. Now the current time in tests will change depending on the date the test is run.

## Authentication

The `test-fixtures` folder contains several fixtures:

- `base.ts`: a base fixture without authentication that is extended by the other fixtures
- `platform.ts`: a fixture that authenticates a platform user

By using the platform fixture for example you can automatically authenticate a basic platform user.
In the test file you can edit and save the user, for example if you want to add permissions.
The user for the worker can be acquired by calling `WorkderData.user`.
`WorkerData.configureUser` contains helper methods to configure the user.
The user can be reset by calling `WorkerData.resetUser`, or `WorkderData.resetDatabase` if other data should be reset also.

## Ports and domains (running several e2e runs at once)

Every worker gets a _slot_: its API/dashboard/registration/webshop ports (`6000`, `6100`, `6200`,
`6300` + slot) and its domains (`playwright-<service>-<slot>.stamhoofd`) are all derived from it.

A run does not start at slot 0 but reserves a block of consecutive slots, one per worker, in the
global setup: `CaddyService.reserveRouteManifest` walks through the blocks and takes the first one
that no other route manifest reserves _and_ whose ports can all be bound. The block it settled on
is written to a route manifest (`playwright-<instance>-<pid>`) that the CLI merges into the shared
Caddy config, and passed to the workers through `PLAYWRIGHT_SLOT_OFFSET`. So a run started from
another worktree, or while `stam dev` is running, gets its own ports, domains and SSO server
instead of fighting over the same ones. The manifest is removed again in the global teardown, and
manifests of a run that crashed are ignored as soon as its process is gone.

Consequences worth knowing:

- The number of workers has to be known before the tests start. Set `PLAYWRIGHT_WORKER_COUNT`
  (`stam test e2e --workers N` does this) instead of passing `--workers` to Playwright directly.
- At most `slotPoolSize` (30) workers can run at the same time across all runs on one machine.
- Nothing may derive a port, domain or database name before the global setup reserved the block, so
  the reservation happens before the frontend build and the migrations start.

## Databases

Each worker gets its own database, named `stamhoofd-playwright[-<instance>]-<slot>` after its slot,
with the instance name of the worktree in it for every worktree except the primary one. So two runs
never share a database, not even when they connect to the same MySQL server, and a checkout on
another branch migrates its own databases. The prefix is passed in by `stam test e2e`
(`PLAYWRIGHT_DB_PREFIX`), the databases are created and migrated in the global setup, and they are
kept between runs so the migrations don't have to run again.

Which MySQL the run uses follows the MySQL mode of the computer (see the CLI README): by default
`stam test e2e` starts a MySQL container for the run; in the `shared` and `local` modes it connects
to the shared `stamhoofd-mysql` container or a MySQL running on this machine. Only the connection
changes: the databases and their names stay the same.

## Test file naming

Seperate test files for each userMode exist.
Tests for userMode `platform` end with `-platform`, tests for userMode `organization` end with `-organization`.
Each worker authenticates a user. This way every test file can share the same user without having to authenticate again. If tests for different userModes would be mixed the authentication would have to be done again every time the userMode changes.

## Phone tests (WebKit and Chromium)

Files ending in `.phone.spec.ts` run in the projects `phone-webkit` (iPhone 15, the engine of iOS Safari) and `phone-chromium` (Pixel 7), not in the desktop `chromium` project. Every other test only runs in desktop Chromium. CI installs WebKit for this next to Chromium. Locally, install it once with `pnpm --dir tests/playwright exec playwright install webkit`.

Playwright has no touch gestures: dispatch `touchstart`, `touchmove` and `touchend` with `locator.dispatchEvent` (see `bottom-sheet.phone.spec.ts`). These events do not scroll the page natively, and a headless browser has no virtual keyboard, so that spec replaces `window.visualViewport` to simulate one.

Components that no view uses yet can get a test page in `frontend/app/web-app/playwright`. Only the Playwright build includes those pages, at `/playwright/<name>.html` on the dashboard.

## Android and iOS tests (real keyboard)

Files ending in `.android.spec.ts` run in a browser in an Android emulator, and files ending in `.ios.spec.ts` in Safari in an iOS simulator, with the real keyboard and real taps. Files ending in `.android-app.spec.ts` and `.ios-app.spec.ts` do the same with our own app, which gets the height of the keyboard in another way. They check that the keyboard does not cover the field the user types in or the button of a step, which no other test can: the other browsers have no keyboard. New versions of these browsers sometimes change this.

The weekly run in CI runs them, and reports a failure in Slack. Run them on a pull request with the label `ci: run weekly tests`, or on a branch with `gh workflow run ci.yml --ref <branch>`.

| Job                          | Version                                                                                                                                                                                                        |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Android Tests (newest)`     | The newest Android with the Chromium that was built last, so we notice a problem before that version of Chrome comes out. It is not a finished version: a failure can also be a bug that Chromium still fixes. |
| `Android Tests (36)`         | Android 16 with Chrome 133                                                                                                                                                                                     |
| `Android Tests (older)`      | Another older Android every week, with the Chrome it came with                                                                                                                                                 |
| `iOS Tests (newest)`, `(26)` | The newest iOS and iOS 26 on the runners of GitHub                                                                                                                                                             |
| `iOS Tests (18.5)`           | iOS 18.5                                                                                                                                                                                                       |

When a test fails, you do not need a phone to see why. The summary of the run, a comment on the pull request and Slack (weekly run) link to a page with the screen at that moment, with lines for the keyboard, the field and the button, and a video. The artifact `android-<version>` or `ios-<version>` of the run has the same and more, such as the crashes of the browser. Open its `safari.xcresult` with Xcode to see the video of an iPhone next to every step.

Do not measure animations: the emulators in CI are too slow for that. Always wait until nothing moves before checking a position, and never wait for a fixed time.

### Run the Android tests

Start an emulator with a `Google APIs` image (not `Google Play`) of Android 14 or later, for example from Android Studio, and run:

```bash
PLAYWRIGHT_ANDROID_BROWSER=com.android.chrome pnpm stam test e2e --workers 1
```

With this variable, only the Android tests run. Other browsers based on Chromium work too, with their package name (`org.chromium.chrome` for [Chromium snapshots](https://commondatastorage.googleapis.com/chromium-browser-snapshots/index.html?prefix=Android_Arm64/)).

Use `AndroidPhone` to tap and type. A `click()` of Playwright moves a mouse, which can open the keyboard. Check positions with `phone.expectLayout()`: it waits until nothing moves, and asks Android where the keyboard is, because what the browser tells the page can be wrong.

### Run the iOS tests

You need a Mac with Xcode 26 or later. This creates and starts a new iPhone, and prints the variable for the next command:

```bash
tests/playwright/scripts/start-ios-simulator.sh newest
PLAYWRIGHT_IOS_DEVICE=<id> pnpm stam test e2e --workers 1
```

With this variable, only the iOS tests run. To run only one of the tests, add for example `--grep "iOS app"`. Remove the iPhone afterwards with `xcrun simctl delete <id>`.

### Run the tests of our own app

Build the shared packages, build the app, and add the variable that the script prints to one of the commands above:

```bash
pnpm run build:shared
tests/playwright/scripts/build-app.sh android   # or ios. Android needs Java 21 in JAVA_HOME
```

The app has no backend until a test gives it one with `phone.openApp()` or `iPhone.installApp()`. Use an emulator with Android 14 or later: the web view of older ones is too old for the app. Nothing tests the keyboard on Android 10 and older, where the app uses another method (`receiveKeyboardInsets` in `MainActivity.java`).

### Write iOS tests

Playwright cannot control Safari on iOS. The `.ios.spec.ts` or `.ios-app.spec.ts` file creates the data, and starts a UI test of the Xcode project in `ios/`, which has the steps and the checks. Use `Phone.tap()` and not `XCUIElement.tap()`: that one first scrolls to the element, which hides that our page did not.

iOS only shows texts to that test, no test ids. The webshop of `createPhoneWebshop()` therefore gives buttons and fields their test id as label. The test of our own app searches the Dutch texts.

## Error resolving

Here are some solutions for errors that may appear.

### Database error

Try dropping the database for the worker.
