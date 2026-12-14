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
- Was a rule of the preset disabled on a line? Then ask why.

## B0. Does a new library use the `library` preset?

The preset is optional, but a new library switches it on from its first commit. An existing library
switches it on when its code follows the rules.
