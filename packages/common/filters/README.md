# @stamhoofd/common-filters

The `StamhoofdFilter` and `SortList` types and the generic filter compiler (`compileFilter`, `filterDefinitionsToCompiler`, ...).

This lives outside `@stamhoofd/structures` so that `@stamhoofd/node-sql` can compile filters to SQL without depending on all structures. It only depends on other libraries in `/packages` and does not use the `$t` or `STAMHOOFD` globals; `@stamhoofd/structures` re-exports everything from here, so application code keeps importing from `@stamhoofd/structures`.

Import by subpath, e.g. `@stamhoofd/common-filters/StamhoofdFilter`.

## Filters in a URL

`StamhoofdFilterUrl` writes a filter as text for a URL and reads it back (`encodeFilterForUrl`, `decodeFilterFromUrl`). Tables and other views with a filter button keep their filter in the `filter` query parameter with `useUIFilterInUrl` (`@stamhoofd/components`), so a reload or a shared link shows the same filter. A filter that takes more than 2000 characters in the URL stays out of it (`maximumFilterUrlLength`), because servers and CDNs can refuse very long URLs. The view keeps that filter in the sessionStorage of the tab instead, so a reload still shows it, until the filter is short enough again, is cleared or the view closes. A filter in the URL wins over the one in sessionStorage.

```text
{ "$and": [{ "city": { "$contains": "Gent" } }, { "age": { "$gte": 18 } }] }
/leden/alle?filter=($and:!((city:($contains:Gent)),(age:($gte:18))))
```

The format is [Rison](https://github.com/Nanonid/rison) (`Rison.ts`): the same structure as JSON, with characters that need no escaping in a URL. Objects are `(key:value,...)`, arrays `!(...)`, `true`/`false`/`null` are `!t`/`!f`/`!n`, and strings are quoted with `'` only when they contain special characters or start with a digit or `-` (inside quotes, `!` escapes `'` and `!`). A Date is written as in the API JSON: `($:$date,value:<milliseconds>)`. Every filter reads back exactly the same, including the key order. As with JSON, `undefined` values are left out, `-0` reads back as `0`, `NaN` and `Infinity` as `null`, and an object that looks like a Date (exactly `$` and a numeric `value`) reads back as a Date.

Two differences with rison.js: `$` is allowed in strings without quotes, so operators such as `$and` need no quotes (browsers write `'` in a query string as `%27`), and object keys keep their order. The decoder still reads standard Rison.

Why Rison:

- Compact JSON with `encodeURIComponent` keeps the structure, but `{`, `}`, `"` and `[` are percent-encoded, so the URL is unreadable: `%7B%22%24and%22%3A%5B...`.
- Base64url JSON is safe and short, but not readable at all.
- Rison stays readable, is a known format, and the encoder and decoder are small enough to keep in this package without a dependency.

The query string keeps `( ) ! * , : @ $ /` unencoded (`formatSearchParams` in `@stamhoofd/browser-navigation`); other characters, such as spaces (`+`), `&`, `=`, `#` and `%`, are percent-encoded. Browsers also write `'` as `%27`.
