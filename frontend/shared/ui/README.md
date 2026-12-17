# @stamhoofd/ui

The Stamhoofd design system: presentational Vue components for building views. A view should consist
(almost) only of these components, instead of HTML elements with style classes.

Run the Storybook to browse the components:

```bash
cd frontend/shared/ui && pnpm storybook
```

It opens on http://localhost:6006 and uses the static test environment, so it needs no running services.
Use the Platform toolbar button to switch between web, iOS and Android, and the Viewport button to switch between
phone, tablet and desktop. Combine both for a device: iOS on a phone viewport behaves like an iPhone.

## Rules

- **Presentational only.** Components get data through props and slots, and report changes through
  events and `v-model`. They never fetch data, read the session or import `@stamhoofd/structures`.
- **Isolated.** The package may only depend on the packages in `stamhoofd.approvedDependencies` and
  `stamhoofd.approvedDevDependencies` of its `package.json`. Lint checks the imports
  (`stamhoofd/approved-dependencies`) and a test checks the declared dependencies. A new dependency needs
  approval in review before it is added to those lists.
- **No app globals.** Components never use `$t`, `$isAndroid`, `$OS`, `STAMHOOFD` or other global properties
  that an app installs, because a component that relies on them cannot be used or tested without that app.
  Use `useTranslate()` from `@stamhoofd/frontend-i18n/I18nController` and the hooks of
  `@stamhoofd/web-environment` (`useIsAndroid()`, `useIsPhone()`...). Lint blocks `$`-prefixed globals and
  `STAMHOOFD`; the type checker blocks the other globals of `@stamhoofd/components`, because this package does not
  include its `vue.d.ts`. Keep the translate
  function named `$t` (`const $t = useTranslate()`) and call it in the script, so the translation tooling
  still finds the keys: `const label = $t('%KC')`.
- **`ST` prefix.** Every component starts with `ST` (`STView`, `STTitle`), like the existing ones, so names
  never collide with HTML elements and are easy to recognise in templates.
- **No barrel file.** Import each component from its own path:
  `import STView from '@stamhoofd/ui/layout/STView.vue'`.
- **Same DOM as before.** A component renders the markup and classes that views used before, so the
  styling in `@stamhoofd/scss` keeps working and migrating a view does not change how it looks.
- **Typed API.** Use `defineProps`, `defineModel` and `defineSlots` with a short doc comment on every prop
  and slot that is not obvious. Storybook shows them in the docs tab.
- **Every component has a story** (`*.stories.ts` next to the component) with the common variants, and
  a test (`*.test.ts`) for behaviour that is not only styling. `STNavigationBar` moved here without changes and gets
  a test when someone next works on it. Use `setTestDevice()` from `tests/environment.ts` to test another platform.
- **Accessible by default.** Use semantic elements, `aria-label` on icon-only buttons and keep the
  accessibility panel in Storybook free of violations.
- **Translations.** Default texts use existing translation keys. Props that are visible text accept already
  translated strings.

## Components

| Component                                    | Replaces                                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `layout/STView.vue`                          | `<div class="st-view">` + `STNavigationBar` + `<main>` + `STToolbar`                          |
| `layout/STList.vue`, `layout/STListItem.vue` | moved from `@stamhoofd/components`                                                            |
| `navigation/STNavigationBar.vue`             | moved from `@stamhoofd/components`                                                            |
| `navigation/STToolbar.vue`                   | moved from `@stamhoofd/components`                                                            |
| `typography/STTitle.vue`                     | `<h1>`, `<h2>`, `<aside class="style-title-prefix">`, `.title-suffix`, `h2.style-with-button` |
| `inputs/STSearchBar.vue`                     | `.input-with-buttons` with a search field                                                     |
| `inputs/STFilterButton.vue`                  | the filter button next to a search field                                                      |

## Migration

1. Make every common pattern available here. Components that moved keep a deprecated re-export in
   `@stamhoofd/components`, so existing imports and global registrations keep working.
   Copy the format of an existing `.vue` re-export exactly (for example
   `components/src/layout/STList.vue`). Vite recognises that format and resolves the old path to the
   moved component, so hot reload keeps working (`movedComponentPlugin` in `@stamhoofd/vite-config`).
2. Migrate views one by one: import from `@stamhoofd/ui` and replace raw markup with components.
3. Remove the re-exports in `@stamhoofd/components` once nothing uses them.

### Example

Before:

```vue
<template>
    <div class="st-view">
        <STNavigationBar :title="$t('%44')" />
        <main>
            <h1>{{ $t('%44') }}</h1>
            <div class="input-with-buttons">
                <div>
                    <form
                        class="input-icon-container icon search small gray"
                        @submit.prevent="blurFocus"
                    >
                        <input
                            v-model="searchQuery"
                            class="input"
                            type="search"
                            :placeholder="$t('%KC')"
                        />
                    </form>
                </div>
                <div>
                    <button type="button" class="button text" @click="editFilter">
                        <span class="icon filter" />
                        <span class="hide-small">{{ $t('%2J') }}</span>
                    </button>
                </div>
            </div>
        </main>
    </div>
</template>
```

After:

```vue
<template>
    <STView :title="$t('%44')">
        <STSearchBar v-model="searchQuery">
            <STFilterButton :active="hasFilter" @click="editFilter" />
        </STSearchBar>
    </STView>
</template>
```
