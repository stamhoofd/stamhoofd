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
- Messages about a webshop or an order can arrive in any order, see `version` below.
- A stock keeps at most 20,000 free units ready. More are added when they run out.
- Queries go through the models in `src/models/` and the query builder. Changes run in `transaction`,
  which sets the isolation level that keeps visitors from waiting for each other.
- All times come from the clock of MySQL. When the release job did not run for more than 30 seconds,
  the end times of all carts move up by that time.

`stam dev` starts the service on `https://reservations.stamhoofd`. Run its tests with
`pnpm stam test reservations`.

## API

Everything is JSON. The path starts with the version of the structures, e.g. `/v421/sales/…`. The bodies
are defined in `shared/structures/src/reservations/Reservation.ts`; the names between brackets below are
classes in that file. `saleId` is always the id of the webshop.

| Route                                                  | Used by   | What it does                             |
| ------------------------------------------------------ | --------- | ---------------------------------------- |
| `POST /sales/:saleId/sessions`                         | browser   | Starts the cart of a visitor             |
| `POST /sales/:saleId/cart`                             | browser   | Makes the reservations match the cart    |
| `GET /sales/:saleId/cart`                              | browser   | Shows what the visitor holds             |
| `POST /sales/:saleId/cart/extend`                      | browser   | Starts the timer again                   |
| `GET /sales/:saleId/availability`                      | everybody | Shows what is free                       |
| `POST /internal/sales`                                 | API       | Stores what can run out in a webshop     |
| `POST /internal/sales/:saleId/orders/:orderId/payment` | API       | Decides whether an order can be placed   |
| `POST /internal/sales/:saleId/orders/:orderId`         | API       | Makes the reservations match an order    |
| `GET /internal/sales/:saleId/usage`                    | API       | Counts what is in orders                 |
| `GET /internal/pending-orders/:after`                  | API       | Lists orders that wait for their payment |

### From cart to order

1. The API stores the webshop with `POST /internal/sales`, and again after every change.
2. The browser starts a session and sends the cart after every change. It gets a **proof** for every
   reservation.
3. The browser places the order at the API, with the proofs. The API checks their signature without asking
   the service.
4. The API calls `…/payment`. This is the only moment that decides whether the order can be placed.
5. After that, the API sends the state of the order with every change: `final`, `failed` or `canceled`.

The status of a reservation:

| Status      | Meaning                                            | Ends                                                   |
| ----------- | -------------------------------------------------- | ------------------------------------------------------ |
| `cart`      | Held for a visitor                                 | When the timer ends                                    |
| `payment`   | In an order that is not paid yet                   | Never on its own, only when the API says so            |
| `final`     | In a valid order                                   | When the order is canceled or changed                  |
| `releasing` | Let go, not free yet                               | In the next round of the release job, twice per second |
| `released`  | Holds nothing. Kept for an order that is paid late |                                                        |

The timer is 10 minutes. Every change to the cart starts it again, up to 30 minutes in total. All
reservations of a visitor end together. After a failed payment the visitor gets 5 minutes to try again.
The durations are in `src/durations.ts`.

### Routes for visitors

`src/endpoints/visitors`. All of them except `sessions` and `availability` need
`Authorization: Bearer <session token>`.

#### `POST /sales/:saleId/sessions`

No body. Answers with `{ "token": "…" }` (`ReservationSession`). The token is valid for 30 days, only for
this webshop. The browser keeps it, so the visitor has the same cart after a reload.

#### `POST /sales/:saleId/cart`

Always send the **whole** cart (`ReservationCartRequest`). What is missing is let go.

```json
{
    "version": 1,
    "reservations": [
        {
            "id": "cc2a0b07-1489-4c3e-aa66-cd642bbcb055",
            "items": [{ "stock": "product:a", "quantity": 5 }],
            "partial": true
        }
    ]
}
```

- `version`: higher for every request of this visitor, also from another tab. Keep the last value next to
  the token. Sending the same request again is safe.
- `id`: a UUID chosen by the browser, one per line in the cart.
- `items`: every stock the line needs, each of them once. Leave out what has no limit: a stock that the API
  never sent makes the line fail with `unknown_stock`. A stock with seats always needs `seats`, with as many
  keys as the `quantity`.
- `partial`: reserve as many complete pieces as possible, instead of all or nothing. Every item needs the
  same quantity then, and no seats.

The answer is the whole cart (`ReservationCart`). Here only 3 were free:

```json
{
    "expiresIn": 599996,
    "reservations": [
        {
            "id": "cc2a0b07-1489-4c3e-aa66-cd642bbcb055",
            "items": [{ "stock": "product:a", "quantity": 3, "seats": null }],
            "proof": "eyJhbGciOiJFZERTQSJ9…"
        }
    ],
    "problems": [
        {
            "id": "cc2a0b07-1489-4c3e-aa66-cd642bbcb055",
            "reason": "not_available",
            "stocks": ["product:a"]
        }
    ]
}
```

- `expiresIn`: milliseconds until everything ends, or `null` for an empty cart. Not a date, because the
  clock of a visitor can be wrong.
- `proof`: a JWT (EdDSA), valid for 1 hour. The API checks it with `RESERVATIONS_PUBLIC_KEY`: the audience
  is `proof`, `sale` is the webshop and `sub` is the id of the reservation. Always check the audience, because
  session tokens have the same key. A valid proof does not mean that it is still reserved.
- `problems`: the lines that are not completely reserved. The request itself still succeeds. Such a line
  keeps what it already had, also without `partial`, so always read `reservations`.

| `reason`          | Meaning                             | What to do                                          |
| ----------------- | ----------------------------------- | --------------------------------------------------- |
| `not_available`   | Not enough is free                  | Choose less, or try again later                     |
| `maximum_reached` | More than one visitor can have      | Choose less                                         |
| `unknown_stock`   | The webshop changed in the meantime | Load the webshop again                              |
| `ordered`         | It is in an order already           | Try again after the payment failed, or use a new id |
| `expired`         | The time is over                    | Send the line again with a new id                   |

#### `GET /sales/:saleId/cart`

The same answer, but `problems` is always empty.

#### `POST /sales/:saleId/cart/extend`

No body. The same answer, but `problems` is always empty. The browser calls it after every step of the
checkout. It does not bring back what already ended.

#### `GET /sales/:saleId/availability`

The same for everybody, at most one second old (`SaleAvailability`).

```json
{
    "status": "active",
    "stocks": [
        { "key": "product:a", "free": 0, "held": 3, "takenSeats": null },
        { "key": "seats:b", "free": 1, "held": 0, "takenSeats": [] }
    ]
}
```

- `free`: without the seats that only administrators can choose.
- `held`: in a cart, in a payment or just let go, so it can still become free.
- `takenSeats`: the seats in a cart or an order, also those of this visitor. `null` for a stock without
  seats. Free seats for administrators are not in it, the webshop knows those.

A stock that is no longer limited is not in the list.

### Routes for the API

`src/endpoints/api`. Never expose `/internal` to the internet. Every request also needs a signature:

- `X-Timestamp`: the current time in milliseconds. At most one minute off.
- `X-Signature`: `signInternal('reservations', method, path, timestamp, body)` from
  `@stamhoofd/backend-env`, with the shared `INTERNAL_SECRET_KEY`. `path` is without the version prefix and
  `body` is the exact text that is sent, or an empty string.

In the API, `src/services/ReservationsClient.ts` does this.

`version` is the time in milliseconds at which the API read the webshop or the order. A message that is
older than the last one changes nothing and still answers with 200. Only `…/payment` then fails with
`reservation_expired`.

#### `POST /internal/sales`

```json
{
    "id": "9cd220d7-6765-45f7-89c0-62d656dc2bc0",
    "version": 1798311380000,
    "status": "active",
    "stocks": [
        { "key": "product:a", "capacity": 3, "maximumPerVisitor": 20 },
        {
            "key": "seats:b",
            "capacity": 1,
            "seats": [{ "key": "[\"s\",\"A\",\"1\"]", "adminOnly": false }]
        }
    ]
}
```

- `status`: `active`, or `paused` to refuse every change to a cart. Orders continue.
- `stocks`: everything that can run out (`ReservationStock`). A stock that is missing is no longer limited.
  `shared/structures/src/reservations/webshopStocks.ts` makes this list.
- `key`: 1 to 150 visible ASCII characters without spaces.
- `maximumPerVisitor`: most units in the cart of one visitor. Optional.
- `capacity`: can be lower than what was sold. Nothing is free then. For seats, their number is used.

No answer body.

#### `POST /internal/sales/:saleId/orders/:orderId/payment`

Moves reservations from the cart to the order: all of them, or none (`OrderReservations`).

```json
{
    "version": 1798311380000,
    "lines": [
        {
            "id": "line",
            "items": [{ "stock": "product:a", "quantity": 2 }],
            "reservationId": "cc2a0b07-1489-4c3e-aa66-cd642bbcb055"
        }
    ]
}
```

- `id`: the id of the line in the order. Unique, and the same in every message about this order: the
  service finds the reservation with it.
- `reservationId`: every line has its own reservation.

Fails with `reservation_expired` when a reservation is not held any more or does not contain what is in
the line. `meta.reservations` has their ids. Sending the same request again is safe. The API has to check
the proofs first: the service does not know who placed the order.

#### `POST /internal/sales/:saleId/orders/:orderId`

The same body with a `state` (`final` when it is missing). `reservationId` is not used. Use it for
everything that happens after the order was placed, for orders of administrators and for the import of
existing orders. It also succeeds when nothing is free. The webshop has to be stored first.

| `state`    | What happens                                                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `payment`  | The order gets everything in `lines` and waits for its payment. Lines that are gone are let go                                           |
| `final`    | The same, but the order is valid                                                                                                         |
| `failed`   | The visitor gets the reservations back in the cart for 5 minutes. Without a visitor, or when the order was `final`, everything is let go |
| `canceled` | Everything is let go                                                                                                                     |

#### `GET /internal/sales/:saleId/usage`

`[{ "key": "product:a", "payment": 0, "final": 2 }]` (`StockUsage`), to compare with the orders in the
API. Empty for an unknown webshop.

#### `GET /internal/pending-orders/:after`

Orders of all webshops that have been in `payment` for more than 5 minutes
(`PendingOrderReservation`), so the API can check whether they exist. At most 1000, sorted by `orderId`.
Start with `0`, and continue with the last id you got.

```json
[
    {
        "saleId": "9cd220d7-6765-45f7-89c0-62d656dc2bc0",
        "orderId": "ff63b14f-bcac-4bc6-9b49-33168febd496",
        "since": 1798311380000
    }
]
```

### Errors

```json
{ "errors": [{ "code": "old_cart", "message": "A newer cart was saved already" }] }
```

| Status | `code`                | When                                                                                                                |
| ------ | --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| 400    | `invalid_json`        | The body is empty or is not JSON                                                                                    |
| 400    | `missing_version`     | The path has no version                                                                                             |
| 400    | `invalid_field`       | The body does not have the right fields, `field` has the name                                                       |
| 400    | `invalid_cart`        | The cart breaks a rule of `POST …/cart` or a limit, e.g. an id that is not a UUID or the same stock twice in a line |
| 400    | `missing_reservation` | A line without `reservationId` in `…/payment`                                                                       |
| 400    | `invalid_lines`       | Two lines of an order with the same id. Not checked by `…/payment`                                                  |
| 401    | `invalid_session`     | The token is missing, expired or from another webshop: start a new session                                          |
| 401    | `invalid_signature`   | The signature or the time of an internal request is wrong                                                           |
| 404    | `unknown_sale`        | The API never sent this webshop                                                                                     |
| 409    | `old_cart`            | A newer cart was saved already, e.g. from another tab                                                               |
| 409    | `sale_paused`         | The webshop is paused or unknown                                                                                    |
| 409    | `reservation_expired` | See `…/payment`                                                                                                     |
| 411    | `length_required`     | A body without `Content-Length`                                                                                     |
| 413    | `body_too_large`      | More than 100 KB, or 20 MB for the API                                                                              |
| 429    | `rate_limit`          | `meta.retryAfter` has the seconds to wait                                                                           |
| 500    | `internal_error`      | Something unexpected                                                                                                |

### Limits

- Per address: 600 `POST` requests per minute to the routes for visitors. Every process counts on its own.
- Per cart: 200 lines and 500 items.
- Per line: 100 items, and 200 units of one stock (`maximum_reached`).
- A visitor is a session, and anybody can start a new one. So `maximumPerVisitor` keeps a cart fair, but
  does not stop a script that holds a whole sale with many sessions.

## Migrations

`src/migrations/` only creates and changes the tables of this service. The `migrations` table with the
history is shared with the API, so a file name can not exist in both.

`stam dev` runs them on startup, elsewhere they run before the deploy:

```bash
pnpm run migrations
```
