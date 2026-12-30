# Translations

You can use `$t` anywhere in your code to translate text.

When adding new strings, simply wrap your text with it. We have automated scripts that will eventually replace your new strings with a unique id. And we’ll automatically translate it to all languages. This will happen before release, you shouldn’t do it manually locally (only on the main branch).

```typescript
$t('Hello world');
```

Will get replaced with

```typescript
$t('%a7I');
```

Always pass a literal text: `$t(variable)` or `$t(a ? 'x' : 'y')` is not allowed (use `a ? $t('x') : $t('y')`). The scripts can't find other texts, and the build of an app only includes the translations whose id is literally in its code ([`filterLocalesPlugin`](../../frontend/shared/vite-config/filterLocalesPlugin.ts)). An id that is missing from the build is shown to the user instead of the text. The lint rule `stamhoofd/no-dynamic-t` checks this for functions named `$t`, so always use that name: `const $t = useTranslate()`.

To keep the translations readable, use a VSCode extension such as **`i18n-ally`** (this has been configured correctly for our code).

---

## Advanced

The \$t method will work normally in all places. In some very specific cases we’ve added wrappers to make sure they also work in unit tests. If you ever get errors, please ask Simon Backx

For questions about the automatic translations, ask Bjarne

## Libraries in `/packages`

Libraries in `/packages` are standalone and published to npm, so they never use `$t`. They throw errors with a `code` and no `human` message. The API adds the translated message for those codes in `HumanErrorMessageMiddleware`: add new codes there.
