# Simple errors

`@stamhoofd/common-errors` contains the error classes shared by the browser and backend.

```ts
import { SimpleError, SimpleErrors } from '@stamhoofd/common-errors';
```

Run `pnpm stam test errors` for tests and `pnpm stam check typecheck @stamhoofd/common-errors`
for production and test typechecking. Shared builds produce JavaScript in `dist`
and declarations in `dist-types`.

Errors accepts the structural `ErrorData` decoding contract without depending on
the encoding package. Encoding owns cross-package round-trip tests. All consumers
use the same workspace error implementation.

Use `errorDiagnostics(error)` when logging a caught exception locally. It extracts
a recognized exception type and code, numeric HTTP status and up to eight
application source locations. It omits messages, causes and provider responses.
Keep these diagnostics out of remote log records.
