# Simple database

A simple library that helps you perform basic database operations (save, delete...) but gives you the possibility to write your own queries instead of using automated - non optimized - queries.

The idea is to provide a type safe ORM. The problem in most ORMs is that you never know what relation is already loaded and which is not. Simple database will generate compile time errors when a relation is not loaded by using the power of TypeScript.

Again, simplicity also means a bit more boilerplate code. But that will make the code only more customizeable and maintainable in the future.

## Installation

Declare `"@stamhoofd/node-database": "workspace:*"` in consuming workspaces.
Run `pnpm stam test database`, `pnpm stam check lint @stamhoofd/node-database`, and
`pnpm stam check typecheck @stamhoofd/node-database` from the repository root.

The managed test runner owns MySQL. Tests use the shared test environment and
the library's fixture migrations. The package ships one bundled ESM build with
the shims needed by migration discovery. On the repository's Node version,
both `import` and `require()` load that build. Declarations are emitted into
`dist-types`, and migration SQL and `@stamhoofd/node-database/data/*` exports
remain available.

## Example

See [Defining and saving models](docs/models.md) for column defaults, change
detection and structures stored in JSON columns.

```ts
type TestModelWithFriends = TestModel & { friends: TestModel[] };

class TestModel extends Model {
    static table = 'testModels';

    @column({ primary: true, type: 'integer' })
    id: number | null = null;

    @column({ type: 'string' })
    name: string;

    @column({ type: 'integer' })
    count: number;

    @column({ type: 'boolean' })
    isActive: boolean;

    @column({ type: 'datetime' })
    createdOn: Date;

    @column({ type: 'date', nullable: true })
    birthDay: Date | null = null;

    @column({ foreignKey: TestModel.partner, type: 'integer', nullable: true })
    partnerId: number | null = null; // null = no address

    // Relations are defined as static properties, but you could define them however you like
    static partner = new ManyToOneRelation(TestModel, 'partner');
    static friends = new ManyToManyRelation(TestModel, TestModel, 'friends');

    static async getWithFriends(id: number): Promise<TestModelWithFriends | undefined> {
        // ... implementation with join here
        // note the type safe return type that indicates that the relation is loaded
    }

    // You can only use this method when the relation 'friends' is loaded
    logFriendCount(this: TestModelWithFriends) {
        console.log('I have ' + this.friends.length + ' friends');
    }
}
```

A very basic usage example would be the following code. Please note that we could still make some changes to the API to remove some boilerplate code (if possible). We would be able to make this shorter if TypeScript would support type guards on async methods.

```ts
const model = await TestModel.getByID(12);
if (!model) {
    throw new Error('Not found');
}
await TestModel.friends.load(model);
if (TestModel.friends.isLoaded(model)) {
    // model.friends is defined here
    console.log('He has ' + model.friends.length + ' friends');
    model.logFriendCount();
}

model.logFriendCount(); // will throw a compile error
```

## Multiple databases

Queries that don't receive an explicit connection run on `Database.instance`: the instance built from
the environment variables, unless the async context they run in was given another one.

```ts
const statistics = new DatabaseInstance({ host: '...', database: 'statistics' });

// Everything in here - models, queries, migrations - runs on the statistics database
await DatabaseInstance.use(statistics, async () => {
    await Database.instance.select('SELECT * from members');
});
```

Migrations take the database they run on directly, and keep their history in its own `migrations`
table:

```ts
await Migration.runAll(__dirname + '/migrations', { database: statistics });
```

Use the package's OpenTelemetry logger inside migrations and seeds, for example
`logger.emit({ severityNumber: SeverityNumber.INFO, body: 'Updating members' })`.
The caller's log processors control verbosity. See [observability](../../../contributing/observability.md)
for the lifecycle events and privacy rules.

## Tracing

Every query is a span named after its operation and first table, such as
`SELECT payments`. It shares the active parent when there is one; otherwise it
starts a new trace. `BEGIN`, `COMMIT` and `ROLLBACK` are spans too.

`db.query.text` holds the query with its placeholders, never the bound values.
String literals in the query are replaced by `?`, because raw queries can contain
values. JSON paths such as `"$.name"` and numbers stay readable, so pass sensitive
numbers as a parameter. Lists of five or more placeholders are shortened and text
stops after 10,000 characters. Comments are left out, except optimizer hints such
as `MAX_EXECUTION_TIME`. The `error.type` of a failed query is the MySQL or network
error code, or `execution` when there is none. Connection details and error
messages are left out.
Queries from the SQL builder include all their physical table names.

Waiting for a pool connection has no span. When the application enables metrics,
checkout and queries record separate duration histograms, including failures.
Neither depends on a recording span. Transaction control calls do not count as
queries.
See [SQL builder tracing](../sql/README.md#tracing-built-queries) and
the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).

## Failed queries

A failed query throws a `DatabaseError`. Its message is the error code and the query
without values, such as `ER_DUP_ENTRY: INSERT INTO users SET ?`, so it is safe to
report. Check `error.code` to handle a specific failure. MySQL's own error is in
`error.cause`. It can contain values, so never log or report it. When no connection
could be opened there is no query to show, and the driver's error is thrown as is.

## Pool saturation metrics

When application metrics are enabled, the query duration histogram and the pool
gauges carry `pool_role`: `main` for the default pool, `statistics` for the
platform statistics pool, `migration` for temporary pools that create databases,
and `other` for unclassified pools. Queries using connections obtained outside
the wrapper are attributed to `other`. No database names, addresses, SQL or
values are recorded.

`db.client.connection.wait_time` measures, in seconds, how long it took to get a
connection from the pool, with an `outcome` of `success` or `error`. It follows the
[OpenTelemetry conventions](https://opentelemetry.io/docs/specs/semconv/db/database-metrics/),
so the role is in `db.client.connection.pool.name` instead of `pool_role`. In
Prometheus these are `db_client_connection_wait_time` and
`db_client_connection_pool_name`.

The pool gauges are:

| Metric                                              | Meaning                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `stamhoofd.db.pool.connection_limit`                | Configured limit for the role. Zero means unlimited or no open pools remain.                          |
| `stamhoofd.db.pool.pending`                         | Wrapper checkouts awaiting a connection, including new connections still opening.                     |
| `stamhoofd.db.pool.oldest_pending.milliseconds`     | Age of the oldest checkout attempt still waiting.                                                     |
| `stamhoofd.db.pool.checked_out`                     | Connections held by ordinary queries, transactions, or callers of `DatabaseInstance.getConnection()`. |
| `stamhoofd.db.pool.oldest_checked_out.milliseconds` | Age of the longest-held checkout, including ordinary queries.                                         |
| `stamhoofd.db.pool.transactions`                    | `DatabaseInstance.beginTransaction()` calls holding a checkout.                                       |
| `stamhoofd.db.pool.oldest_transaction.milliseconds` | Age of the oldest transaction checkout, from before `BEGIN` through connection cleanup.               |

Read `pending` alongside `checked_out` and `connection_limit`. For example,
if all ten connections are checked out and three requests are pending, the
pool is full. A rising `oldest_pending` shows that at least one request keeps
waiting. Check `oldest_transaction` to see whether a long transaction could
be holding a connection. Transactions are already included in `checked_out`.

Within a process, the gauges sum counts and take the maximum age across pools
of the same role. One pool can be full even if another has spare capacity.
An idle role reports zero activity and zero age. The gauges include operations
that have not settled, such as stuck queries, transaction callbacks, or
`BEGIN`, commit and rollback calls. They measure application-held connections;
a lease remains visible if its socket is lost while application work still
holds it. Work waiting for a transaction's checkout appears as pending until
the connection arrives. After-commit handlers run after the lease has ended.

Queries that borrow an explicit or transaction connection use its original pool
role without counting it twice. Ordinary queries and transactions release their
own checkouts. Callers of `getConnection()` must release or destroy the returned
connection themselves. The wrapper tracks that cleanup even when mysql2 hands
the connection directly to another caller without emitting a pool release event.

These measurements do not depend on trace sampling and run without querying
MySQL at scrape time. Raw driver pool operations and transactions created
outside `DatabaseInstance.beginTransaction()` are outside the respective
gauges' coverage.

## Running tests

To run tests, make sure you create a .env file first. Setup a test database and run the migrations first.

```
yarn migrations
```

### Example .env file

```
# Database
DB_HOST=localhost
DB_USER=root
DB_PASS=root
DB_DATABASE=simple-database-tests
```

Without `DB_USE_SSL`, the client fetches the RSA public key of MySQL over the plain connection when `caching_sha2_password` needs it (an empty authentication cache, e.g. after a MySQL restart). Set `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=false` to refuse that, and connect over TLS instead.
