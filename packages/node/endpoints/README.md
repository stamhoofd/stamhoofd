# Simple endpoints

Typed Node.js endpoints using simple-encoding decoders.

Inside this repository, depend on `@stamhoofd/node-endpoints` with `workspace:*`.
Run `pnpm stam check lint @stamhoofd/node-endpoints` and
`pnpm stam check typecheck @stamhoofd/node-endpoints` from the repository root.
This package has no upstream test files; consumer API suites exercise its routing.

See [Writing endpoints](docs/endpoints.md) for the endpoint lifecycle and an example. For hook order and registration, see the [middleware lifecycle diagram](docs/endpoints.md#middleware-lifecycle).
