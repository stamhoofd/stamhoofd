# @stamhoofd/scss (deprecated)

Global styles of the frontend: variables (`base/variables.scss`), text styles (`base/text-styles.scss`), and the styles
of elements, components and layouts that views use through classes (`.button`, `.input`, `.st-view`,
`.style-title-list`...).

This package is deprecated. Its styles move to [`@stamhoofd/ui`](../ui/README.md), so that each component owns its
styling and views no longer need style classes:

- **Variables** become design tokens (CSS custom properties) in `@stamhoofd/ui`.
- **Element, component and layout styles** move into the `ST` component that renders that markup. For example, the
  styles of `.st-view` move into `STView` once views no longer use the class directly.
- **Global styles** (reset, fonts, body) move to a stylesheet of `@stamhoofd/ui` that apps import.

Until then, `@stamhoofd/ui` and the apps still import this package. Do not add new styles here: put them in the
component that needs them. Remove a style from this package once nothing uses its class anymore, and remove the
package when it is empty. See [Building UI with the design system](../../../contributing/frontend/design-system.md).
