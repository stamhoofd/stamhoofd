# Reservations

Keeps track of what is still free in a webshop. What a visitor puts in the cart is held until its
timer ends, so nobody else can order it.

The service has a MySQL of its own (`STAMHOOFD.reservationsDatabase`) and never connects to the main
database. It stores no names, email addresses or other personal data. A webshop uses it only after it
was switched on for that webshop.

## How it works

- A **sale** is one webshop. A **stock** is one thing in it that can run out: a product, a price, an
  option, the seats of a product or a time slot.
- Every stock has one row per unit in `units`. A unit belongs to at most one reservation, so nothing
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
- Queries go through the models in `src/models/` and the query builder. They run on the database
  of this service inside `withReservationsDatabase`: every request, round of the release job and test
  is wrapped in it.
- All times come from the clock of MySQL. When the release job did not run for more than 30 seconds,
  the end times of all carts move up by that time.

## Migrations

`src/migrations/` belongs to the database of this service and has its own history there.

```bash
pnpm stam test reservations
```
