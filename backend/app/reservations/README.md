# Reservations

Keeps track of what is still free in a webshop. What a visitor puts in the cart is held until its
timer ends, so nobody else can order it.

The service connects with the same `DB_*` settings as the API and only uses its own tables
(`reservations` and `reservation_*`), so it can run on the same database or, for a busy platform, on a
MySQL of its own. `reservation_updates` belongs to the API. The service stores no names, email addresses
or other personal data. A webshop uses it only after it was switched on for that webshop.

## How it works

- A **sale** is one webshop. A **stock** is one thing in it that can run out: a product, a price, an
  option, the seats of a product or a time slot.
- Every stock has one row per unit in `reservation_units`. A unit belongs to at most one reservation, so nothing
  can be sold twice.
- A visitor always sends the whole cart (`setCart`). Units that one line no longer needs go to the
  other lines first, so moving something within the cart never loses it. The browser counts its
  requests: an older cart never replaces a newer one.
- Reserving locks free units with `FOR UPDATE SKIP LOCKED`. Visitors never wait for each other, and
  everything is decided in MySQL, so several processes can run on several servers.
- Letting go only marks a reservation. The release job (`src/release.ts`) is the only code that makes
  units free.
- An order that already exists always gets its units (`saveOrder`), also when nothing is free. The
  stock then has more units than its capacity until enough of them are let go.
- Messages about a webshop or an order carry the time at which the API read it. The service ignores a
  message that is older than the last one, so messages can arrive in any order.
- A stock keeps at most 20,000 free units ready. More are added when they run out.
- Queries go through the models in `src/models/` and the query builder. Changes run in `transaction`,
  which sets the isolation level that keeps visitors from waiting for each other.
- All times come from the clock of MySQL. When the release job did not run for more than 30 seconds,
  the end times of all carts move up by that time.

`stam dev` starts the service on `https://reservations.stamhoofd`. Run its tests with
`pnpm stam test reservations`.

## Routes

- `src/endpoints/visitors` is used by the browser of a visitor. A session token identifies the cart.
- `src/endpoints/api` is only for the API, which signs every request with `INTERNAL_SECRET_KEY`.
- The API checks the proof of every reservation in an order with `RESERVATIONS_PUBLIC_KEY`, without
  asking the service. The id in it is the secret that shows that the visitor made the reservation.
  Whether it is still held is only decided by `startPayment`.

- Everything a visitor can send is limited: 600 changes per minute per address, 200 units per stock in
  a line, 200 lines and 500 items per cart, and 100 KB per request.
- A visitor is a session, and anybody can start a new one. So `maximumPerVisitor` keeps a cart fair,
  but does not stop a script that holds a whole sale with many sessions.

## Migrations

`src/migrations/` only creates and changes the tables of this service. The `migrations` table with the
history is shared with the API, so a file name can not exist in both.

`stam dev` runs them on startup, elsewhere they run before the deploy:

```bash
pnpm run migrations
```
