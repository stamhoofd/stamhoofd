# Backend applications

The API, backup, redirecter, renderer, [reservations service](reservations/README.md) and statistics syncer export their application from
`src/application.ts`. Both [shared runners](../../packages/node/application/README.md) load
`dist/src/application.js` from the application's working directory. `pnpm run start` in each
application builds it and invokes the production runner after its shared dependencies are built.

The API, reservations service and statistics syncer have separate migration commands (`pnpm run migrations`).
