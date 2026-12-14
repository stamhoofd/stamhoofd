# Libraries

A library is a package that other packages import, such as the ones in `shared`, `backend/shared`
and `packages`. Someone who opens one for the first time should know within a minute what it is for
and how to call it, the way they would with a well-kept public npm package.

Two things keep it that way:

- **The linter.** The optional `library` preset checks what a tool can check: the entry point lists
  every public name, `package.json` lists every entry point, everything public has TSDoc, and the
  source is strictly typed. See [the lint configuration](../shared/eslint/README.md#libraries).
- **Review.** This page: what a tool cannot judge.

## Review checklist

- Is it a new library? Then it switches the `library` preset on. ([B0](#b0-does-a-new-library-use-the-library-preset))
- Did an entry point or the `exports` in `package.json` change? Then the public API changed: is
  every new name used by a caller? ([B1](#b1-is-each-public-name-needed))
- Does each new comment tell you something you could not read from the signature?
  ([B2](#b2-does-the-tsdoc-say-something-the-signature-does-not))
- Was a rule of the preset disabled on a line? Then ask why.

## B0. Does a new library use the `library` preset?

The preset is optional, but a new library switches it on from its first commit. An existing library
switches it on when its code follows the rules.

## B1. Is each public name needed?

- **Export what a caller outside the package uses today.** Not what might be useful later.
  Exporting more is easy afterwards; removing is a breaking change.
- **One name for one thing.** Do not add a shorthand for something a caller can already do with the
  names that exist. A caller of `signed-pdf` passes the policy itself:
  `verifyPdfSignature(bytes, FOD_JUSTITIE_SIGNATURE_POLICY)`.
- **Test helpers live in `tests/`.** Code in `src` ships to callers.
- **No parameters that only tests use.** A function does not take a `now` parameter. A test moves
  the clock instead (`vi.useFakeTimers().setSystemTime(date)`), so the test runs the same function
  as production.
- **No types of a dependency in the public API.** Otherwise every caller needs that dependency too,
  and replacing it is a breaking change. `signed-pdf` answers with certificates as bytes
  (`Uint8Array[]`), not as `pkijs.Certificate[]`.
- **A second entry point needs a reason.** It is allowed when it is listed by name in `exports` and
  holds code that should not load for every caller: another runtime, a heavy dependency, or code
  only tests use. Otherwise the name belongs in the main entry point.

## B2. Does the TSDoc say something the signature does not?

- **First sentence: what the caller gets.**
- **Then what the types cannot say:** what it throws and when, units (bytes, milliseconds),
  defaults, whether it does network requests, what it deliberately does not do.
- **`@param` and `@throws` only when they add something.** "`bytes` - the bytes" adds nothing.
- **Do not repeat the name or the type.** A comment that could be generated from the signature
  should not exist.

Internal code: comment a decision someone would otherwise undo, nothing else.
