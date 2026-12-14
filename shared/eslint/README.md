# Shared ESLint configuration

`eslint-plugin-stamhoofd` exports base, backend, frontend, and shared flat configurations.

For backend logging guidance, see [Observability in Stamhoofd](../../contributing/observability.md).

The presets exclude whole Oxc-owned packages through `src/ownership.js`, including
when invoked from nested package directories. See the
[shared Oxlint guide](../oxlint/README.md) for policy reuse and package migration.

## Libraries

The `library` preset is optional. A package that other packages import as a library adds it after
its usual preset:

```js
import stamhoofdEslint from 'eslint-plugin-stamhoofd';

export default [...stamhoofdEslint.configs.shared, ...stamhoofdEslint.configs.library];
```

It works the same in a package linted by Oxlint: that package keeps this `eslint.config.js` as its
policy and converts it in `oxlint.config.mts`, as described in the
[shared Oxlint guide](../oxlint/README.md). `signed-pdf` and `certificate-revocation` do this.

Its rules look at the entry points of the package: the source files that `exports` in
`package.json` points to, usually only `src/index.ts`. A package with several entry points needs no
extra configuration.

### `stamhoofd/explicit-entry-point`

An entry point may not contain `export * from` or `export * as`. Write each name:

```ts
export { verifyPdfSignature } from './verifyPdfSignature.js';
```

Adding to the public API is then one visible line in a diff, and nothing becomes public because a
file happened to export it.

### `stamhoofd/explicit-exports`

`package.json` has an `exports` field, and none of its keys holds a wildcard such as `./*.js`.

Without `exports`, or with a wildcard in it, every file of the package can be imported, whatever
its entry points list. Internal files then get callers and can no longer change freely.

### `stamhoofd/documented-public-api`

A TSDoc comment (`/** … */`) is mandatory on:

- every function, class, constant, type, interface and enum that an entry point exports;
- every property and method of an exported interface, object type or class.

It is not mandatory on:

- anything the entry points do not export, even when its own file exports it for another file;
- private and protected members, and constructors;
- the members of an enum;
- names re-exported from another package, which documents them itself.

The comment goes where the name is declared, not in the entry point. The rule reports in the entry
point, on the line that makes the name public. It reads the other files from disk, so an editor
shows a fix after saving.

### Strict typing

In the source of the library, outside tests:

- `any` is not written;
- a value whose type is `any` is not assigned, passed, called, returned or read from;
- every function states its return type, and every exported function the types of its parameters.

The base configuration turns these rules off, because of untyped dependencies and Vue templates.
They cover the whole source and not only the entry points: a value typed `any` inside a library
reaches its callers as soon as a public function returns it. Where a dependency really has no
types, disable the rule on that line and say why:

```ts
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- tiptap ships no types for marks
```

## Formatting

`pnpm stam check format` uses the syntax-only runner in `bin/format.mjs`. It retains
each file's effective configuration but runs only rules whose metadata declares
`type: 'layout'`, with TypeScript project services disabled. `--fix` applies layout
fixes only. Remaining warnings and syntax errors fail the command; correctness
checks belong to `stam check lint`.

Formatting uses one process and a separate content-based ESLint cache, including a
fingerprint of the local rule implementations. Semantic linting does not use this
per-file cache because imported types can affect unchanged files.

`@stylistic/indent-binary-ops` is disabled in all presets because it conflicts with
`@stylistic/indent` on TypeScript unions (upstream issue #676). Keep `indent` enabled.

## Security diagnostics

All configurations include the upstream recommended presets from `eslint-plugin-secure-coding`, `eslint-plugin-node-security`, and `eslint-plugin-no-unsanitized`, without overriding their severities. Unicorn is limited to `unicorn/no-unsafe-json-serialization`; its broad recommended preset is not enabled. Rules apply globally because browser packages also contain Node scripts and shared libraries can manipulate the DOM. The DOM rules do not check Vue `v-html` expressions.

Findings require review, not every diagnostic is a vulnerability. Generic authentication checks do not establish that Stamhoofd's endpoint classes enforce the correct permissions.

Reviewed false positives use line-level suppressions with the trust boundary documented at the call site. Recommended presets stay enabled globally. These exceptions cover bundled/repository-owned dynamic imports, development credentials, intentional attack and CI-shell fixtures, already escaped XML, plain-text output, and advisory UI checks.

Email editor markup is deliberately rendered as HTML: `EditorView` builds smart variables from application-generated replacements, whose table/login-detail builders escape user values. `EmailStyler.format` receives `editor.getHTML()` from the TipTap schema, not arbitrary HTML. Changes that introduce new replacement producers or raw-HTML callers must preserve those boundaries; `Replacement.getHtmlForWebDisplay()` only rewrites attachment URLs and is not a sanitizer. Translation replacement keys intentionally contain repository-authored regex syntax, so the dynamic-regex diagnostic is suppressed only there.

The shell-command finding in `TranslationManager` is handled separately by `andreasbackx/prevented-injection-translation`; it is not suppressed here. Renderer cache diagnostics remain outside this cleanup. The separate `andreasbackx/logging-dkim-keys` change must likewise not be duplicated.

`pnpm stam check lint` runs the normal errors-only checks. To inspect warnings for a package, use `pnpm --filter <package> exec eslint .`, as documented in the CLI guide. Do not autofix security diagnostics indiscriminately.

Run configuration and custom-rule tests with `pnpm stam test eslint`.
