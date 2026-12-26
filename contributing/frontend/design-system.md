# Building UI with the design system

## What `@stamhoofd/ui` is

`@stamhoofd/ui` is the Stamhoofd design system: the Vue components that decide how Stamhoofd looks and behaves,
with a story for every component in its Storybook (`pnpm stam storybook`). A view should be built
(almost) only from these components.

It holds presentational components only. They get data through props and slots, report changes through events and
`v-model`, and work without an app: no data fetching, session, `@stamhoofd/structures` or app globals. Lint and tests
keep the package isolated (see the [package rules](../../frontend/shared/ui/README.md#rules)).

Everything that knows about Stamhoofd data stays in `@stamhoofd/components` or the apps: member views, payment
forms, tables wired to an endpoint, and the services they use. Those are built from `@stamhoofd/ui` components.

Every component in `@stamhoofd/ui` starts with `ST` (`STView`, `STTitle`, `STSearchBar`), and a test enforces it. New
components outside `@stamhoofd/ui` never start with `ST`, so `ST` in a template means the component comes from the
design system. A wrapper with data gets the name without the prefix: `STAddressInput` in `@stamhoofd/ui`,
`AddressInput` in `@stamhoofd/components`. Some older components in `@stamhoofd/components` still start with `ST`
until they move or are renamed.

## Building UI

Which rules apply depends on what you are doing:

- **New UI** (a new view, or a new part of a view): build it from `@stamhoofd/ui` components and follow the steps
  below.
- **A change to existing UI** (a bugfix or a small change in a view that still uses legacy patterns): stay within the
  task. In the parts you change, use an `ST` component where one exists, and otherwise follow the pattern the view
  already uses. Only port or propose new components when the user asks for it.
- In both cases, never add new legacy patterns where an `ST` component exists (see [Legacy patterns](#legacy-patterns)).

Steps for new UI:

1. **Use the components of `@stamhoofd/ui`** as building blocks. Check Storybook for what exists and how it looks on
   web, iOS and Android, and on phones and desktop.
2. **A building block is missing, but Stamhoofd already has it elsewhere** (a component in `@stamhoofd/components`,
   or markup with style classes that several views repeat): port it to a new `ST` component in `@stamhoofd/ui`, with
   stories and tests. Keep the same markup and classes, so existing styling keeps working. When you move an existing
   component, leave a deprecated re-export at its old path (see the
   [migration steps](../../frontend/shared/ui/README.md#migration)).
3. **The building block does not exist anywhere yet**: first open a separate design pull request that only proposes
   the new components. It contains their stories, and screenshots in the description (web and mobile, and every state
   that matters). Simon Backx (`SimonBackx` on GitHub) reviews every design pull request. Ask for feedback in the
   `#design` Slack channel with the pull request and the screenshots. Build the feature with those components after
   the design pull request is approved.

### Actions of a view

Actions have a fixed place, the same on a phone and on a desktop:

- **At the top**: editing, as it applies to the whole view, next to the (…) menu with the other actions.
- **At the bottom**: only the main action, the one users open the view for. Most views have none.

For example, reviewing a camp notification is the main action, so it is at the bottom. A button to edit the whole
notification would go to the top. Editing one part of a view is an icon next to that part. **Actions of a view** in
Storybook covers the other actions.

## When a component belongs in `@stamhoofd/ui`

Add a component when:

- it is a visual pattern that more than one view uses, or will use;
- it has no knowledge of Stamhoofd data: everything it shows comes in through props and slots.

Do not add a component when:

- it needs data, the session, an endpoint or business rules: build a wrapper in `@stamhoofd/components` around
  `@stamhoofd/ui` components instead (see below);
- it is the layout of one view: compose that view from existing components;
- it is a variation of an existing component: extend that component with a prop, a variant or a slot.

### Components that need data or other libraries

Add the component to `@stamhoofd/ui` barebones first, without those dependencies, and wrap it in a component that
adds them in `@stamhoofd/components`. For example, an address input in `@stamhoofd/ui` shows the fields and the
errors it gets through props. The address input in `@stamhoofd/components` uses it and validates the address through
our server.

A new runtime dependency of `@stamhoofd/ui` needs approval: it is listed in `stamhoofd.approvedDependencies` of the
package's `package.json`, and lint blocks anything else.

## From small to large

Add components in this order, and only build on components of the same or a lower level:

1. **Tokens and layout building blocks.** Colors, spacing, typography, radii and shadows as CSS custom properties in
   `@stamhoofd/ui`, and components that only arrange other components (stacks, columns, spacing). The existing
   variables in `@stamhoofd/scss` move there.
2. **Primitives.** The smallest components with their own look: text, headings, buttons, inputs, checkboxes, icons.
3. **Composite components.** Components built from primitives: search bars, list items, toolbars, views.

When a composite component needs a primitive that does not exist yet, add the primitive first, in a separate commit
or pull request.

## Component conventions

Components look and work the same way across the library, so you can guess the API of a component you have not used
before. These conventions follow what other large design systems do (GitLab UI, Primer, Radix).

### Names

- `ST` followed by what the component is, in PascalCase and singular: `STButton`, `STTitle`, `STCheckbox`. Name it
  after what it is, not where it is used: an `STButton` with a variant instead of an `STSaveButton`.
- The parts of a component start with its name: `STList` and `STListItem`, `STDialog` and `STDialogTitle`. The
  component shares its state with its parts through provide/inject.
- One component per file; the file has the name of the component.

### Groups

Every component lives in the folder of its group. The Storybook title follows the folder (`Layout/STView`).

| Folder       | Contains                                                     |
| ------------ | ------------------------------------------------------------ |
| `layout`     | views, lists, stacks, columns                                |
| `typography` | titles and text                                              |
| `actions`    | buttons and links                                            |
| `inputs`     | fields, checkboxes, search bars                              |
| `navigation` | navigation bars, toolbars, tabs                              |
| `feedback`   | errors, messages, spinners                                   |
| `overlays`   | menus, dialogs, popovers                                     |
| `containers` | components that show other components (`STInheritComponent`) |

### Props

- The same concept has the same name and values in every component:

    | Prop                            | Values                                                             |
    | ------------------------------- | ------------------------------------------------------------------ |
    | `size`                          | `small`, `medium`, `large`                                         |
    | `variant`                       | the look or meaning, such as `primary`, `secondary`, `destructive` |
    | `disabled`, `loading`           | booleans                                                           |
    | `label`, `title`, `placeholder` | already translated text                                            |

- Booleans are adjectives without `is` or `has` (`disabled`, `selectable`) and default to `false`. To switch off
  default behaviour, use a negative name: `hideTitle`.
- Use one prop with a list of values instead of booleans that exclude each other: `width="small"`, not `small` and
  `fullWidth`.
- Values are lowercase, with kebab-case for several words.
- No props that pass classes or styles: add a variant or another prop that says what is needed.
- Do not give a prop the name of an HTML attribute that means something else.

### Slots and events

- Content goes in slots. Short texts can be props (`label`, `title`, `placeholder`).
- Slot names come from a fixed list: `default`, `left`, `right`, `prefix`, `suffix`, `actions`, `footer`. A slot in an
  area of a larger component is named `<area>-<position>`, such as `navigation-left` in `STView`.
- Events have the Vue names of native events, without an `on` prefix (`click`, `change`, `select`), and are declared
  with `defineEmits`. Values use `v-model` (`defineModel`).

Components that moved from `@stamhoofd/components` keep their API until someone reworks them, even where it does not
follow these conventions yet (such as `withAnimation` on `STList`).

## Best practices

These apply to new components and to components you rework. Components that moved from `@stamhoofd/components`
keep their legacy markup and styling (for example margins and styles from `@stamhoofd/scss`) until someone reworks
them, so views look the same after migrating.

- **Composition over configuration.** Pass content through slots, and keep props for behaviour and variants (see
  [Component conventions](#component-conventions)).
- **Controlled components.** Inputs keep no copy of the data: the value comes in and goes out through `v-model`.
- **The parent decides the spacing.** A component has no outer margin. Layout components space their children,
  for example with `gap`.
- **A component owns its styling.** Style it through its own class and the tokens. Do not style it through its
  context (`main > h1`, `.st-view .button`). A component never alters the styling of another component, not even
  through its class (`> .st-button`, `:deep(.st-filter-pill)`): it uses the component and passes props, such as
  `touchArea` on `STButton`. Add a prop when the component has none for it yet.
- **Platform differences through hooks.** Use the hooks of `@stamhoofd/web-environment` (`useIsAndroid()`,
  `useIsPhone()`) and `useTranslate()` instead of global properties or body classes.
- **Accessible by default.** Use semantic elements, give every input and icon-only button a label, support the
  keyboard, and keep the accessibility panel in Storybook free of violations.
- **A typed, documented API.** Use `defineProps`, `defineModel` and `defineSlots`, with a short comment on every prop
  and slot that is not obvious. Storybook shows them in the docs tab.
- **Stories for every state.** Cover the variants, empty, loading, error, disabled and long content, and check them
  with the Platform and Viewport toolbar buttons. A story shows only the component, composed as in the app: no rebuilt
  screens, story logic or invented actions.
- **Tests for behaviour.** Test what is not only styling: events, `v-model`, platform differences
  (`setTestDevice()`), accessibility labels.
- **Stable API.** Change a component in a way that keeps existing usages working, or migrate them in the same pull
  request. Deprecate a path before you remove it.

## Legacy patterns

Much of the frontend still uses patterns that new code should avoid:

- **HTML elements in views.** `h1`, `h2`, `p`, `hr`, `span`, `div`, `label`, `input`, `button`... Use the
  `@stamhoofd/ui` components instead.
- **Style classes and custom CSS in views.** `style-title-list`, `style-description`, `button primary`, `st-view`,
  `input`... These belong inside the components of `@stamhoofd/ui`. The classes that views still use are documented
  in [View building blocks](building-blocks.md).
- **`@stamhoofd/scss`.** The package with these global styles is deprecated, and its styles move to `@stamhoofd/ui`
  (see [its README](../../frontend/shared/scss/README.md)). Do not add new styles to it: put them in the component
  that needs them.

Migrate step by step, as described in [Building UI](#building-ui): new UI uses `@stamhoofd/ui` components, and a
change to existing UI uses them in the parts it changes. Where `@stamhoofd/ui` has no component or example yet for what
you build, ask a person or the designer to review the UI.
