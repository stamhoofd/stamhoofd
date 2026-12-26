# Backend applications

The API, backup, redirecter, renderer and statistics syncer export their application from
`src/application.ts`. Both [shared runners](../../packages/node/application/README.md) load
`dist/src/application.js` from the application's working directory. `pnpm run start` in each
application builds it and invokes the production runner after its shared dependencies are built.

The [reservations service](reservations/README.md) does not run yet: it only has its database and rules.

The API and statistics syncer have separate migration commands (`pnpm run migrations`).
