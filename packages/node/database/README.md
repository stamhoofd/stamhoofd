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

Use `Migration.output.log(message)` and `Migration.output.error(message, cause)`
for operator messages inside migration bodies. They use the runner's `output`
option, so callers can stream progress, buffer it, or keep it quiet.

## Tracing

Pool checkout (`mysql.acquire`) and driver calls (`mysql.execute`) are separate
spans. They share the active parent when there is one; otherwise each starts a
new trace. Queries on an existing connection skip checkout.
When the application enables metrics, checkout and driver queries also record
separate duration histograms, including failures. Neither histogram depends on
a recording span. Transaction control calls do not count as queries.
Spans contain fixed MySQL operation names and failure categories, without SQL,
bindings, connection details, or error text. Recording execution spans can
also include distinct physical table names supplied by the SQL builder.
See [SQL builder tracing](../sql/README.md#tracing-built-queries) and
the [observability guide](../../../contributing/observability.md#traces-which-operation-took-time).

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
