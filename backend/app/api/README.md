# Stamhoofd backend application

To run, make sure you set your environment variables.

You can create a `.env` file:

```
# Database
DB_HOST=localhost
DB_USER=root
DB_PASS=root
DB_DATABASE=stamhoofd

# SMTP server (for sending emails)
SMTP_HOST=email-smtp.eu-west-1.amazonaws.com
SMTP_USERNAME=xxxx
SMTP_PASSWORD=xxxx
SMTP_PORT=xxxx
```

## Setup

From the repository root, install dependencies and run the migrations to setup the database.

```bash
pnpm install
pnpm run build:shared
pnpm --dir backend/app/api run migrations
```

## Running

From the repository root:

```bash
pnpm stam dev backend
```

The API exports `@stamhoofd/backend/application`. See [One API, two runners](../../../packages/node/application/README.md#one-api-two-runners) for the development and PM2 entry points and their dependencies.

## Workflow traces

Organization traces separate scope resolution, authentication and assembly.
Assembly contains the period/group and webshop-preview stages. Invoice PDF
traces separate the authenticated renderer call, storage upload and invoice
save. Stages use the active trace when available and start a new trace
otherwise. They use fixed names and omit document, credential and organization
data.

## Testing

From the repository root:

```bash
pnpm stam test api
```

## Payment provider requests

`stamhoofd.payment.provider.request.duration` measures outbound HTTP attempts in
milliseconds. Group by `provider` and `outcome`. The histogram count
includes each SDK retry and each page of a settlement walk. A 503 followed by a
200 adds one `server_error` and one `success`, even if saving the result fails.
HTTP success does not mean the customer paid.

Stripe and Mollie SDK timings stop at response headers. Axios timings include
reading the response body. Native HTTPS calls report the first observed outcome;
local database work and time between retries are excluded. Each provider's
histogram combines all routes. No URL, payment ID or error message is recorded.
