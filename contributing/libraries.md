# Writing and reviewing TypeScript libraries

Start a review at the package README. You should be able to try the library as a caller,
predict the result, then follow that same call through the implementation to a test.
If you need the author to tell you where to start, the package is missing documentation.

Apply this baseline to new libraries and when migrating an existing library, including
shared packages outside `packages/`. Migrate one package at a time.

## Show callers how to use it

The package’s `README.md` should answer these questions in order:

1. **When should I use this?** Describe the problem, the result and any important limits.
   Say what the caller still owns, such as choosing a policy or shutting down a service.
2. **What do I write?** Show the smallest realistic TypeScript example for the main use
   case. Include imports from the package, setup, representative input, the call and
   how to use the result. Show expected output or an observable effect. Name any
   prerequisites that the example assumes.
3. **What can go wrong?** Show a meaningful failure or edge case and what the caller
   should do. Explain defaults that change the outcome. Link to separate guides for
   other workflows or subpaths when needed.

Link the example to a test that exercises the same public entry point and checks the
advertised result. Reuse an existing test where possible. If setup needs a fixture,
show where to get it. Keep the full API reference beside the declarations.

## Show contributors how it works

Add a **How it works** section to the README, or link from there to a package-local
guide. Start with a short map of the main modules: what each owns, how they interact
and which boundaries matter. Include constraints that are hard to spot in the code,
such as “the parser must run in browsers, so only the Node adapter reads files”.

Trace the example above. Link to the key source files, name the symbols to read in
order and point out the tests that demonstrate the result. Prefer stable names over
line numbers. Skip the file-by-file inventory.

At each significant step, explain what changes and why. Identify where decisions
are made, what must stay true across steps, and where the edge case takes a different
path. For stateful code, explain who owns the state and when it is released. End with
where to change a representative behaviour and how to run the relevant tests.

For example, “`merge.ts` merges records” tells a reviewer little. “`mergeRecords`
indexes the old records by ID before applying updates. It must preserve their original
order because callers display the result directly. Start with the reorder test when
changing how duplicates are handled” gives them a reason to inspect that code.
For a small library, a paragraph with links can be enough.

## Keep the public API small

Start with `package.json`. Follow every supported entry point through its re-exports,
including subpaths and wildcard matches. Check the emitted declarations too: consumers
can depend on members of returned objects even when their types aren’t exported by name.

- Keep an export only when you can describe the caller’s use case. Include types callers
  need to supply options, interpret results or implement an extension point.
- Prefer explicit named exports and `export type` over `export *`. Keep helpers local,
  or export them only between internal modules. Don’t expose internals for tests.
  Make implementation-only class members private.
- Before narrowing an existing API, check repository imports, documentation and published
  usage commitments. Remove accidental exposure where safe. A published export may
  have consumers outside this repository. Flag breaking changes for
  agreement and describe the migration; document the existing API while it remains public.
- When retiring a supported API, use `@deprecated` to tell callers what to use instead.
  A comment such as `@internal` alone doesn’t prevent imports.

## Use TSDoc for package, module and API documentation

Use [TSDoc](https://tsdoc.org/) syntax for every `/** … */` comment. Start each
TypeScript file with a separate summary before imports:

- In the package’s main entry point, describe the whole package and end with
  [`@packageDocumentation`](https://tsdoc.org/pages/tags/packagedocumentation/).
- In other modules, including subpaths and tests, end with `@module`. This is a
  [TypeDoc extension](https://typedoc.org/documents/Tags._module.html) registered
  in the shared [tsdoc.json](../tsdoc.json).

Explain what the file owns and how it fits into the library.
Mention the most important constraint or decision when relevant. A sentence or two
is enough; don’t list every export or repeat the filename.

```ts
/**
 * Matches updates to existing records by ID before the renderer formats them.
 * Preserve input order because the caller displays the result directly.
 *
 * @module
 */
```

### Document contracts

Require **100% TSDoc coverage of the public API**. Put a `/** … */` comment on the
owning declaration, not on each re-export. Cover functions (including exported arrows
and overloads), classes, constructors, methods, accessors, constants, types and their
public members, including options, callbacks and supported subclass hooks.

Describe what the caller can rely on. Include non-obvious inputs, units, defaults,
return semantics, mutation, ordering, side effects and failure conditions where relevant.
Use `@param`, `@returns` and `@throws` when they clarify the contract. Don’t repeat
TypeScript types or just expand the symbol’s name. Write `@param name - description`
using the actual parameter name. Use ordinary comments for implementation notes.
For fallible operations, distinguish thrown errors, rejected promises and returned
failure values. Say whether a failure can leave partial results or require cleanup.

```ts
/**
 * Applies updates in input order without mutating the original records.
 * Missing fields keep their old values; an explicit `null` clears a field.
 *
 * @throws If an update refers to an unknown record ID.
 */
export function applyUpdates(
    records: readonly RecordData[],
    updates: readonly Update[],
): RecordData[] {
    // …
}
```

Internally, require TSDoc for **contracts another contributor needs to know**:

- declarations shared between implementation modules;
- the main steps named in **How it works**;
- local helpers, private members or state with a non-obvious invariant, ordering
  requirement, side effect, ownership rule or failure mode.

For example, document why a cache must be cleared before notifying listeners. Skip
TSDoc on a straightforward local conversion or inline callback. Use a short inline
comment for a surprising decision inside a function. Keep each explanation where
someone changing that behaviour will see it.

## Enable library checks

Enable `strict` in the package’s build and test TypeScript configurations and apply the
[shared library lint preset](../shared/eslint/README.md#library-checks). Fix diagnostics
without weakening public types or hiding errors behind casts or blanket suppressions.

Write tests like usage examples. Let TypeScript infer local and mock return types
unless an annotation clarifies the scenario or checks a public type contract.
Test files still need a module summary, but individual test helpers don’t need
TSDoc. Keep testing utilities consumed by other packages under `src/testing/`
and apply the same rules as for any other public API.

## Guide the review

In the change description, point reviewers to the example, the main decision to
inspect and the test that would fail if it were wrong. Summarise changes to public
imports, types and behaviour, or say explicitly that all three are unchanged.
For example, changing the default sort order affects callers even if the TypeScript
declarations are identical.

Update the affected examples, contributor guide and TSDoc alongside the code.

## Finish a migration

Compare the public entry points and declarations before and after. Account for every
change, including inferred types widened by annotations. Preserve runtime behaviour.
Check TSDoc coverage against the remaining API, then follow the README example through
the linked implementation and tests. Add focused tests if important behaviour is missing.

Run these from the repository root, using the name from `package.json` and the
[CLI test target](../shared/cli/README.md#tests), which can differ:

```sh
# Example: the terminal renderer
stam check lint @stamhoofd/node-opentelemetry-terminal
stam check typecheck @stamhoofd/node-opentelemetry-terminal
stam test opentelemetry-terminal
```

Report the checks, any remaining exceptions and any API decisions that need review.
