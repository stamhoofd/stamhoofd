# @stamhoofd/ui

The Stamhoofd design system: presentational Vue components for building views. A view should consist
(almost) only of these components, instead of HTML elements with style classes.

Read [Building UI with the design system](../../../contributing/frontend/design-system.md) for when a component
belongs here, the order to add components in, the process for new components, and the legacy patterns to avoid.

Run the Storybook to browse the components:

```bash
pnpm stam storybook
```

It serves on http://localhost:6006 and uses the static test environment, so it needs no running services.
When that port is taken, for example by the Storybook of another worktree, it uses the next free port and prints the address.
The Storybook links in this document assume the default port.

Add `--lan` to open Storybook on a phone or tablet in the same network: it then listens on all network interfaces and
prints the network address. Only use it on a network you trust.

Use the Platform toolbar button to switch between web, iOS and Android, and the Viewport button to switch between
phone, tablet and desktop. Combine both for a device: iOS on a phone viewport behaves like an iPhone.

## Rules

- **Presentational only.** Components get data through props and slots, and report changes through
  events and `v-model`. They never fetch data, read the session or import `@stamhoofd/structures`.
- **Isolated.** The package may only depend on the packages in `stamhoofd.approvedDependencies` and
  `stamhoofd.approvedDevDependencies` of its `package.json`. Lint checks the imports
  (`stamhoofd/approved-dependencies`) and a test checks the declared dependencies. A new dependency needs
  approval in review before it is added to those lists. `@stamhoofd/scss` is only a dependency until its styles
  have moved into this package (it is [deprecated](../scss/README.md)).
- **No app globals.** Components never use `$t`, `$isAndroid`, `$OS`, `STAMHOOFD` or other global properties
  that an app installs, because a component that relies on them cannot be used or tested without that app.
  Use the hooks of `@stamhoofd/web-environment`: `useTranslate()` and `useIsAndroid()`, `useIsPhone()`... Lint blocks `$`-prefixed globals and
  `STAMHOOFD`; the type checker blocks the other globals of `@stamhoofd/components`, because this package does not
  include its `vue.d.ts`. Keep the translate
  function named `$t` (`const $t = useTranslate()`) and call it in the script, so the translation tooling
  still finds the keys: `const label = $t('%KC')`.
- **`ST` prefix.** Every component starts with `ST` (`STView`, `STTitle`), and `src/conventions.test.ts` enforces it.
  New components in other packages never use the prefix, but some older components in `@stamhoofd/components`
  still do until they move or are renamed.
- **No styling of other components.** A component never styles another component through its class
  (`:deep(.st-…)`, `:slotted(.st-…)`, `> .st-…`): it passes props or uses a documented slot or context, such as
  `useThumbnailStack()` or `useBottomSheet()`. `src/conventions.test.ts` fails when a component uses the class of
  another component anywhere in its styles, or `:deep`, `:slotted` or `:global` with an `st-` class. Its short allowlist lists the
  exceptions and why. Rules for legacy markup classes such as `.button` and `.input` are tracked in STA-1905.
- **No barrel file.** Import each component from its own path:
  `import STView from '@stamhoofd/ui/layout/STView.vue'`.
- **Same DOM as before.** A component that replaces existing markup renders the same markup and classes, so the
  styling in `@stamhoofd/scss` keeps working and migrating a view does not change how it looks.
- **Stories and tests.** Every component has a story (`*.stories.ts` next to the component) and a test
  (`*.test.ts`) for behaviour that is not only styling. `STNavigationBar` moved here without changes and gets a test
  when someone next works on it. Use `setTestDevice()` from `tests/environment.ts` to test another platform.
  A story shows only the component, per state, through props and slots, composed as the app does it. It does not rebuild
  a screen or its search, selection or menus: test behaviour in the `*.test.ts` of the component or in the app.
- **Translations.** Default texts use existing translation keys. Props that are visible text accept already
  translated strings.
- Follow the [component conventions](../../../contributing/frontend/design-system.md#component-conventions) for
  names, groups, props, slots and events, and the
  [best practices](../../../contributing/frontend/design-system.md#best-practices) for styling and accessibility.

## Components

| Component                                    | Replaces                                                                                                                                     |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `layout/STView.vue`                          | `<div class="st-view">` + `STNavigationBar` + `<main>` + `STToolbar`                                                                         |
| `layout/STList.vue`, `layout/STListItem.vue` | moved from `@stamhoofd/components`                                                                                                           |
| `layout/STSeparator.vue`                     | `<hr>` and `<hr class="style-hr">` between the sections of a view                                                                            |
| `layout/STColumns.vue`                       | New: blocks of information next to each other that stack when they do not fit                                                                |
| `layout/STSplitInputs.vue`                   | `<div class="split-inputs">`: form fields next to each other that stack on phones                                                            |
| `layout/STButtonBar.vue`                     | `.style-button-bar` on a `p`, `div` or `footer`: a row of `STButton`s; `align="right"` replaces `right-align`; `size="small"` in list rows   |
| `navigation/STNavigationBar.vue`             | moved from `@stamhoofd/components`                                                                                                           |
| `navigation/STToolbar.vue`                   | moved from `@stamhoofd/components`                                                                                                           |
| `navigation/STTabBar.vue`                    | the `footer` of `TabBarController`: main navigation at the bottom; glass capsule on iOS, Material 3 navigation bar on Android                |
| `layout/STCard.vue`                          | moved from `@stamhoofd/components`; `align="center"` replaces the `center` class; `size="small"` for a card in a list row                    |
| `layout/STCardGroup.vue`                     | moved from `@stamhoofd/components`                                                                                                           |
| `layout/STGrid.vue`, `layout/STGridItem.vue` | moved from `@stamhoofd/components`                                                                                                           |
| `feedback/STEmptyState.vue`                  | `EmptyStateCard` of `@stamhoofd/components`; the buttons move from the default slot to `actions`                                             |
| `navigation/STBackButton.vue`                | `BackButton`, moved from `@stamhoofd/components`                                                                                             |
| `containers/STInheritComponent.vue`          | `InheritComponent`, moved from `@stamhoofd/components`                                                                                       |
| `typography/STIcon.vue`                      | Standalone `span.icon` glyphs, and colored status icons (`variant`)                                                                          |
| `typography/STTag.vue`                       | Outlined alternative for suitable read-only `style-tag` uses; `filled` for a status with a colored background                                |
| `typography/STStatusIcon.vue`                | New: the icon of a status or result, in the same green, yellow, red or gray everywhere                                                       |
| `feedback/STSkeleton.vue`                    | `style-placeholder-skeleton`: placeholder for text that is loading                                                                           |
| `typography/STPrice.vue`                     | `style-price-base`, `style-price`, `style-discount-old-price` + `style-discount-price`: a formatted amount                                   |
| `typography/STCopyable.vue`                  | `v-copyable` with `style-copyable`; `Copyable` in `@stamhoofd/components` adds the tooltip                                                   |
| `typography/STDefinitionList.vue`            | `dl.details-grid`, `style-definition-label` + `style-definition-text`, icon rows without a label: the properties of one resource             |
| `typography/STDefinitionListItem.vue`        | One row of an `STDefinitionList`: label, value and what belongs to it, such as a description, icon, copy button or action                    |
| `typography/STDefinitionListColumns.vue`     | `split-info`: short values that belong together next to each other in an `STDefinitionList`, such as a row and seat                          |
| `typography/STThumbnail.vue`                 | New: image, initials or icon of a value; `large` replaces `IconContainer`; `thumbnails/` in `@stamhoofd/components` uses it                  |
| `typography/STCountBadge.vue`                | `style-bubble`: a count on a colored background; `small` in the corner of an `STThumbnail` (`count`)                                         |
| `typography/STThumbnailStack.vue`            | New: the thumbnails of several values, slightly overlapping                                                                                  |
| `typography/STIllustration.vue`              | `<img>` in an `illustration-list` and `<img class="style-illustration-img">`: a 32 px illustration before the text of a list row             |
| `typography/STTitle.vue`                     | `<h1>`, `<h2>`, `<aside class="style-title-prefix">`, `.title-suffix`, `h2.style-with-button`                                                |
| `layout/STListItemTitle.vue`                 | `<h3 class="style-title-list">` and `<p class="style-title-prefix-list">` in an `STListItem`; `larger`, `bolder` and `.title-suffix`         |
| `layout/STListItemArrow.vue`                 | `<span class="icon arrow-right-small gray">` in the right slot of a selectable `STListItem`                                                  |
| `leftAlign`, `rightLayout` on `STListItem`   | the `left-center` and `right-stack` classes                                                                                                  |
| `rightAlign` on `STListItem`                 | the `right-top` class                                                                                                                        |
| `inputs/STCheckbox.vue`                      | `Checkbox` remains a legacy wrapper in `@stamhoofd/components`                                                                               |
| `inputs/STRadio.vue`                         | `Radio`, which remains a deprecated wrapper with an untyped model in `@stamhoofd/components`: now reachable with the keyboard                |
| `inputs/STRadioGroup.vue`                    | `RadioGroup`, moved from `@stamhoofd/components`: radios with a label next to each other, as one `radiogroup` with a shared name             |
| `inputs/STStatusPicker.vue`                  | New: two or three bordered fields with a colored icon next to each other, to choose one status, such as an answer                            |
| `inputs/STCheckTile.vue`                     | New: a round photo with a name to check in a grid, such as who is present                                                                    |
| `inputs/STRadioListItem.vue`                 | `RadioListItem` and an `STListItem` label with a `Radio`: an `STRadio`, title, description, content when selected and a footer               |
| `inputs/STInput.vue`                         | `<input class="input">` for text; numbers use `inputmode`, `variant="borderless"` in menus                                                   |
| `inputs/STInput.vue` with `prefix`, `suffix` | Fixed text in a field that is not part of the value: `PrefixInput`, `SuffixInput`                                                            |
| `inputs/STTextarea.vue`                      | `<textarea class="input">`; the classes `small` and `large` become `size`                                                                    |
| `inputs/STDateInput.vue`                     | The field of `DateSelection`; `DateSelection` stays the wrapper with a `Date` and the calendar                                               |
| `inputs/STNumberInput.vue`                   | `FloatInput`, moved from `@stamhoofd/components`; `ignoreArrowKeys` in an `STMenuField`; `mark` or `icon` without room for a label           |
| `inputs/STPriceInput.vue`                    | `PriceInput`, moved from `@stamhoofd/components`: amounts in 1/10,000 euro                                                                   |
| `inputs/STStepperInput.vue`                  | The buttons of `StepperInput`, which stays the wrapper with the translated names and the toast at a limit                                    |
| `inputs/STSearchBar.vue`                     | `.input-with-buttons` with a search field                                                                                                    |
| `navigation/STSteps.vue`                     | the progress of the webshop checkout: the steps of a flow with a progress bar, or "Stap 2 van 4" when they don't fit                         |
| `navigation/STTabs.vue`                      | `ScrollableSegmentedControl`: scrolling tabs with a line below the selected one; the old path adds the legacy margins                        |
| `navigation/STMetricTabs.vue`                | New: totals as tabs above a chart or list, with an `STMetricTab` per total: an amount with a change or a ring                                |
| `inputs/STDropdown.vue`                      | `Dropdown` from `@stamhoofd/components`; `options` with an icon or image open in an `STMenu`, `searchable` adds a search field               |
| `inputs/STCheckboxListItem.vue`              | `STListItem` with an `STCheckbox`, title, description, content when checked and a footer                                                     |
| `inputs/STCheckboxListItemDropdown.vue`      | `STCheckboxListItem` with an `STDropdown` that moves below the text on phones                                                                |
| `actions/STFilterButton.vue`                 | the filter button next to a search field                                                                                                     |
| `actions/STDropdownButton.vue`               | New: a text button with an arrow that opens a menu with options, next to an `STFilterButton`                                                 |
| `actions/STButton.vue`                       | `.button` with `primary`, `secundary`, `destructive`, `text` or `icon`; `outline` replaces `secundary overlay`; `photo` is new: over a photo |
| `actions/STViewActionButton.vue`             | the save button of `SaveView` and `EditorView`: the view passes what the button does, and it chooses the text, icon and color                |
| `actions/STToolButton.vue`                   | New: a small button with an icon above one word, for the operations in the side column of an editor                                          |
| `inputs/STImageCropper.vue`                  | New: chooses the part of a photo to keep, with a fixed or free format; the view around it zooms with buttons and saves                       |
| `inputs/STIconPicker.vue`                    | New: chooses an icon and its color, or an own svg or image; `loadMoreIcons` adds another icon set to the search, `suggestions` come first    |
| `inputs/STColorSwatches.vue`                 | New: a row of colored circles, with an `STColorPicker` below them for any other color                                                        |
| `inputs/STColorPicker.vue`                   | New: an area for saturation and brightness, a slider for the hue and a hex field                                                             |
| `inputs/STColorInput.vue`                    | The field of `ColorInput`, with an `STColorPicker` instead of the browser's; `ColorInput` stays the wrapper that validates                   |
| `typography/STSvgIcon.vue`                   | New: draws the svg of a user in the color of the text. Safe for any svg: it only draws shapes, so never use `v-html` for an svg              |
| `feedback/STSpinner.vue`                     | `Spinner`, moved from `@stamhoofd/components`                                                                                                |
| `feedback/STProgressRing.vue`                | `ProgressRing`, moved from `@stamhoofd/components`; in the corner of an `STThumbnail` it is `progress`                                       |
| `feedback/STProgressPercentage.vue`          | New: a small ring with its percentage, such as how much is sold; `checkmark` shows a checkmark when it is full                               |
| `feedback/STProportionBar.vue`               | New: a card with a number and a bar that shows how a total is divided, with a legend                                                         |
| `feedback/STProportionLine.vue`              | New: only the bar of an `STProportionBar`, such as in a list row                                                                             |
| `layout/STStatusGrid.vue`                    | New: one status per row and column, with fixed names and headers; loads more columns while scrolling                                         |
| `feedback/STToast.vue`                       | The look of `ToastView`: message, variant, icon, spinner, progress line and button; `ToastView` stays the wrapper that shows a `Toast`       |
| `overlays/STTooltip.vue`                     | The balloon of `Tooltip` and its place in the window; `v-tooltip` and `Tooltip` stay the wrappers that show and hide it                      |
| `feedback/STProgressOutline.vue`             | `ProgressOutline`, moved from `@stamhoofd/components`                                                                                        |
| `overlays/STFloatingPanel.vue`               | New: a small surface with text and buttons that floats above a plan, map or drawing; the parent places it                                    |
| `overlays/STFloatingButtons.vue`             | New: icon buttons above a plan or map, such as the zoom buttons, with `STFloatingButton` and the short line of `STStepperInput` in between   |
| `layout/STSidebarItem.vue`                   | New: a row of 30 px in the side column of an editor, such as a layer, with an icon, count, state and actions                                 |
| `layout/STSidebarSection.vue`                | New: a group of `STSidebarItem`s or fields in the side column of an editor, with a small gray title, a description and actions               |
| `overlays/STBottomSheet.vue`                 | new: the surface of `modalDisplayStyle: 'bottom-sheet'` on phones                                                                            |
| `inputs/STFilterPill.vue`                    | New: one active filter with click zones for name, operator, value and remove                                                                 |
| `inputs/STFilterPillBar.vue`                 | New: the active filters below a search field, with + and Wissen                                                                              |
| `inputs/STFilterPillBarSection.vue`          | New: one phrase of a read-only STFilterPillBar (gray text with its pills), spaced apart from the next                                        |
| `overlays/STMenu.vue`                        | New: a compact view in a positionable sheet that looks like a context menu                                                                   |
| `overlays/STMenuSearch.vue`                  | New: the search field at the top of an `STMenu`                                                                                              |
| `overlays/STMenuField.vue`                   | New: an input field above the options of an `STMenu`                                                                                         |
| `overlays/STMenuSection.vue`                 | New: a group of items in an `STMenu`, with an optional title                                                                                 |
| `overlays/STMenuItem.vue`                    | New: a row of at least 32 px in an `STMenu`, with an optional description line, based on the rows of `ContextMenuView`                       |
| `inputs/STConditionList.vue`                 | New: the conditions of a relation or filter group, with en/of and an add button                                                              |
| `typography/STSecondaryText.vue`             | `<p class="style-description-small">` and `style-description` (13 px instead of 14 px); also the lines below a row title                     |
| `typography/STDiff.vue`                      | New: two versions of a short text, with a red or green background behind the words that differ                                               |
| `feedback/STMessageBox.vue`                  | `<p class="info-box">`, `warning-box`, `error-box` and `success-box`, with an optional button; `size="small"` without icon in a list row     |
| `inputs/STInputBox.vue`                      | The label and error around a field; `STInputBox` of `@stamhoofd/components` wraps it for `ErrorBox`                                          |

Use `STCheckbox` beside a button when they perform different actions. The existing `Checkbox` wrapper keeps
legacy row and menu buttons as the sole focus targets. A direct re-export would add nested focusable inputs,
including decorative check marks. [STA-1776](https://linear.app/stamhoofd/issue/STA-1776/maak-zelfstandige-checkboxacties-in-bestaande-rijbuttons-bereikbaar)
tracks separate keyboard access to the existing row actions.

`STCheckbox` is reachable with Tab, toggles with space and shows a primary focus ring around the box. On touch screens
(`pointer: coarse`) the box is 22 px instead of 18 px, and 20 px instead of 16 px with `size="small"`.
`STMenuItem` marks its checkbox `inert`: the menu selects rows with the arrow keys, so the checkbox only shows the state
and is no extra tab stop. On touch screens its rows are at least 44 px high, and an `STThumbnail`
with `larger-on-touch` in the `left` slot is 24 px instead of 20 px. Like `:focus-visible`, the selected row only gets
its gray background after an arrow key, typing on a hardware keyboard or a mouse hover. A touch hides it again, while Enter
still chooses the selected row. After Enter, the next view of the sheet shows its selected row right away.

`STRadio` keeps the markup of `Radio` and compares its `value` with the model like a native radio with `v-model`. Its
`value` must have the type of the model, which the `Radio` wrapper does not check for existing views. The
input is no longer hidden, so it is reachable with Tab, selects with space and shows the same focus ring as
`STCheckbox`. On touch screens the circle is 22 px instead of 18 px. Give the radios of one question the same `name`,
or put them in an `STRadioGroup`, which names them (and is a `radiogroup` when it gets a `label`): Tab then stops once at the question and the arrow keys move the
selection. Radios without a name are separate tab stops.

Use `STRadioListItem` for a choice between rows in an `STList`, instead of an `STListItem` with `element-name="label"`
and a `Radio` in its left slot. The whole row selects, except the controls in its slots, so those no longer need
`@click.stop.prevent`. The default slot only shows while the row is selected. Unlike a label row it has no hover
background, and `STCheckboxListItem` only toggles on its checkbox and text.

```vue
<STList>
    <STRadioListItem v-model="status" value="closed" name="status" :title="closedTitle" :description="closedDescription" />
    <STRadioListItem v-model="status" value="date" name="status" :title="dateTitle">
        <DateSelection v-model="startDate" />
    </STRadioListItem>
</STList>
```

While a finger, pen or mouse button is down, `STMenuItem` and `STCheckboxListItem` show the pressed state of a selectable
`STListItem` (a darker background that fades out) and shrink their checkbox, like `.checkbox:active`. `usePressed` drives
this from pointer events: the checkbox of a menu row never gets `:active`, `STCheckboxListItem` skips the controls in its
slots, and the components do not depend on the touch listener of an app that iOS Safari needs for `:active`. The state
ends when the pointer lifts, or when the pointer or a scroll moves the row more than 10 px. A row that is not selectable
as a whole passes the pressed state to the `pressed` prop of `STListItem`, which shows its click layer.

### Cards and grids

- An `STList` directly in an `STCard` runs from border to border and moves closer to the top and bottom border of
  the card. The list reads this from `useCard()`, so it also works for a list component whose root is an `STList`.
  A list deeper in the card (inside a form) keeps its own margins.
- A selectable `STCard` is one button: put the action as text in its `right` slot, never a second button or an input.
  A selectable `STCard` and a selectable `STGridItem` show a primary focus ring with the keyboard.
- `STGridItem` still takes its variants as classes (`price-grid`, `header`, `right-stack`, `no-border`), and `STGrid`
  takes `split`. Use `STList` for rows without columns that line up.
- `STEmptyState` has no frame: wrap it in an `STCard` where a card fits.

### Group headers

Import `STTableGroupHeader` from `@stamhoofd/ui/layout/STTableGroupHeader.vue`. Replace a custom heading button,
arrow and count with one header. Keep the list inset and spacing in the parent.

```vue
<STTableGroupHeader
    v-model:expanded="open"
    label="Afhalen"
    icon="box"
    variant="tertiary"
    :count="count"
/>
```

Omit `expanded` for a static heading. For an existing collapsed flag, bind `:expanded="!collapsed"` and
`@update:expanded="collapsed = !$event"`. The parent controls row visibility and skips empty groups.
Omit `count` to hide it, pass `null` during loading, or supply a number or localized string.
Use `STTag` for row metadata. The header puts the label in its own span next to the icons.
Long labels truncate on one line while the count stays visible.

## Migration

See the **Docs** tab in Storybook for before-and-after Vue examples and exceptions.

- [Typography/STIcon](http://localhost:6006/?path=/docs/typography-sticon--docs) replaces plain
  `span.icon` glyphs. Map `tiny` to `small` (16 px), `small` to `medium` (20 px) and the default
  to `large` (24 px). `small` uses the bold glyph where there is one, like `tiny`, and `stroke` becomes
  `outlined`. Check button sizing, layered icons and other modifiers before migrating.
  Never place plain text directly beside `STIcon` or add layout markup in the view. The enclosing
  component wraps text in a `span` internally and aligns it with the icon. Use `STTag` for short
  metadata and statuses with icons.
- [Typography/STTag](http://localhost:6006/?path=/docs/typography-sttag--docs) presents short, read-only
  metadata and statuses. Use it for `style-tag` only when the outlined design with a 14 px icon fits.
  The whole tag is 24 px high and at most 280 px wide (200 px for viewports up to 550 px).
  Overflowing text ends in an ellipsis. Keep filled, branded and discount tags when their appearance matters.
- [Feedback/STToast](http://localhost:6006/?path=/docs/feedback-sttoast--docs) is what `ToastView` renders for a
  `Toast`. Keep showing toasts with `Toast.success(…).show()`: the class, its queue (`ToastBox`), the timer and the
  position stay in the apps. The legacy icon classes of a `Toast` map to props: `green`, `red` and `yellow` to
  `variant`, `spinner` to `loading`, and the icon name to `icon`. A toast is a live region for screen readers (`role="alert"` for
  errors, `role="status"` for the others), and the keyboard reaches its button and a close button.
- [Overlays/STTooltip](http://localhost:6006/?path=/docs/overlays-sttooltip--docs) is what `v-tooltip` shows. Keep
  using the directive: it now also shows the tooltip while the element has keyboard focus, and hides it on Escape.
- [Actions/STButton](http://localhost:6006/?path=/docs/actions-stbutton--docs) replaces `<button class="button ...">`
  and `<a class="button ...">` with the classes in the table of its Docs tab. Replace `LoadingButton` around a
  button with the `loading` prop: the spinner shows inside the button instead of over a faded button. Modifiers without a prop (`selected`, `danger`, `limit-space`...) stay on the
  legacy markup until the component gets a variant for them.
- [Navigation/STTabs](http://localhost:6006/?path=/docs/navigation-sttabs--docs) replaces `ScrollableSegmentedControl`
  with the same `items`, `labels`, `icons` and `v-model`. It has no vertical margin: the parent sets the spacing. The
  `item` slot became `suffix`, which only holds what follows the text. Use `STSegmentedControl` for a fixed choice
  between a few short options, and `STTabs` when the number of views can grow.
- [Layout/STListItemTitle](http://localhost:6006/?path=/docs/layout-stlistitemtitle--docs) replaces the raw text of a
  row. `<p class="style-title-prefix-list">` becomes `prefix`, `<h3 class="style-title-list">` becomes `title` (`:level="2"`
  for an `h2`), `larger` becomes `size="large"`, `bolder` becomes `bold`, and a `.title-suffix` becomes `suffix`. A tag
  inside the title goes in the `suffix` slot as an `STTag`. Each `<p class="style-description-small">` below it becomes
  an `STSecondaryText`. Titles with an icon or button inside, the `smaller`, `large` and `red` modifiers, and titles
  that are no `h2` or `h3` (`h1`, `h4`, `p`, `span`) stay on the legacy markup. The title adds the space above the
  description (3 px) before any next element that is not a `<p>`. It renders the prefix and the heading as two elements:
  attributes and classes go to the heading, and `v-show` needs an element around it.
- On `STListItem`, `class="left-center"` becomes `left-align="center"` and `class="right-stack"` becomes
  `right-layout="stack"` and `class="right-top"` becomes `right-align="top"`. The arrow of a selectable row becomes `STListItemArrow`. An `<img>` in an
  `<STList class="illustration-list">` or with `class="style-illustration-img"` becomes
  `<STIllustration :src="..." />` in the left slot, with the illustration imported in the script. The class on the list can stay while other rows still have an
  `<img>`. The legacy 5 px margin after the illustration is gone, so the text of a migrated row starts 5 px more to the
  left above 600 px. The classes keep working, and other classes (`right-description`,
  `no-padding`, `smartphone-wrap`...) have no prop yet.
- [Inputs/STTextarea](http://localhost:6006/?path=/docs/inputs-sttextarea--docs) replaces `<textarea class="input">`.
  Pass `size="small"` or `size="large"` instead of those classes. `maxlength`, `autocomplete`, `enterkeyhint`, `id` and
  native listeners stay on the tag: they go to the `<textarea>`. The field keeps its fixed height and scrolls.
- [Inputs/STInput](http://localhost:6006/?path=/story/inputs-stinput--prefix-and-suffix) with `prefix` or `suffix`
  replaces a plain `PrefixInput` or `SuffixInput`. The fixed text is always gray, and the input is then wrapped in the
  element that draws the box. Attributes, listeners and a class still go to the `<input>`. `PrefixInput` set
  `spellcheck`, `autocorrect`, `autocomplete` and `autocapitalize` itself: pass the ones the field needs. Its
  `placeholder` never showed, and now does. Keep `PrefixInput` for `focusPrefix` or `:fade-prefix="false"`, and
  `SuffixInput` for `autofocus`.
- [Typography/STDefinitionList](http://localhost:6006/?path=/docs/typography-stdefinitionlist--docs) shows the
  properties of one resource, such as a member, payment or order. The label is next to the value. In a list
  narrower than 400 px it is above the value when a word of one of the labels or values does not fit, and icons are hidden. The Docs tab describes how to build a detail view with it: the first list directly below
  the title of the view (without its own title, optionally with icons for all its rows), then a level 2 title per topic and no smaller titles.
  Related resources, such as the payments of an invoice, stay rows in an `STList`, and totals stay a price breakdown.
  Pass text as `value`, which keeps its line breaks, and other content in the default slot, such as an `STPrice`, or an
  `STSkeleton` while it loads. A row without a value is not shown, so it needs no `v-if`, unless it has a `placeholder`.
  Use `copyable` for what people paste elsewhere. In the apps, `EmailAddresses` of `@stamhoofd/components` shows email
  addresses with a warning when emails do not arrive, and `Copyable` also shows the tooltip of `v-copyable`.
  `size="large"` is for what people read at a glance, such as a ticket: colored labels, large values and no icons.
  Size an `STSkeleton` with `--st-skeleton-width` and `--st-skeleton-height` on the component itself, for example
  through a class: nested skeletons inherit them from a container.
- `layout/STSeparator.vue`, `layout/STSplitInputs.vue` and `layout/STButtonBar.vue` render the legacy markup (`hr.style-hr`,
  `.split-inputs`, `.style-button-bar`), so they get the spacing of `@stamhoofd/scss` in a view: 20 px around a separator
  that also covers the horizontal padding of the view, 40 px above a level 2 or 3 `STTitle` without prefix right after it and 15 px above a button bar (10 px after a
  `style-description-small`, 5 px right after a separator). `STSplitInputs` adds no room above or below its fields: use
  fields with a label, which bring their own. `STButtonBar` with `size="small"` does not use the legacy class and has no
  room above it: the parent, such as the footer of an `STListItem`, spaces it. Keep
  `.split-inputs.option` in list rows and `.container` around a section as they are: a parent that spaces its children
  replaces them later.
- [Inputs/STStepperInput](http://localhost:6006/?path=/docs/inputs-ststepperinput--docs) is what `StepperInput`
  renders. Keep using `StepperInput` in the apps: it passes the translated `decreaseLabel` and `increaseLabel` and shows
  the toast for the `limit` event. The button at `min` or `max` is now dimmed and `aria-disabled`, arrow up and down
  step too, and `disabled` switches off both buttons. The component still does not show the value. A Playwright test
  that clicks a button at its limit needs `click({ force: true })`, because the locator waits for an enabled button.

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

### Table rows

Use `STTableRow` for one record in a table’s list view. It owns the vertical spacing.
A row action and a checkbox are independent. Use `STCheckboxListItem` for a setting
where clicking the text should toggle the checkbox.

```vue
<STTableRow
    v-model:selected="selected"
    :label="openLabel"
    :selection-label="selectLabel"
    @click="openOrder"
>
    <STTableRowTitle :title="customer" :suffix="number" :value="total">
        <template #description>
            <STSecondaryText :label="articles" />
            <STFactLine :facts="[{ value: 'Bancontact' }, { label: 'Tafel', value: '12' }]" />
        </template>
        <template v-if="warning" #right>
            <STTag icon="warning" variant="warning" :label="warning" />
        </template>
    </STTableRowTitle>
</STTableRow>
```

- `STTableRowTitle` has a fixed place for everything: the suffix after the title (text, or `#suffix` for an
  `STThumbnailStack`), gray lines in `#description`, tags in
  `#right`, and the value with an optional `note` at the end of the row. The tags move below the text where there is no
  room next to the title. Only show a tag for what needs attention, not for the normal status.
- `STFactLine` puts short values on one line with a dot in between. `STSecondaryText` is for a sentence: it preserves
  line breaks and supports a decorative icon. Use `loading` to show a small spinner instead of the icon. It also works in filters.
- Put a large `STThumbnail` in `#left` of `STTableRow`: the line between two rows then starts at the text.
- `STTableRowSkeleton` replaces a whole row with an action while loading. Set `selectable` if those rows have a checkbox, and `thumbnail` if they have a large `STThumbnail`. Put `aria-busy` on the collection.

- The [STTableRow](http://localhost:6006/?path=/docs/layout-sttablerow--docs) and
  [STTableRowTitle](http://localhost:6006/?path=/docs/layout-sttablerowtitle--docs) stories show every part of a row.
  When migrating, keep field selection, formatting and item counts in the caller. Omit empty slots.

### Display preferences

- `actions/STFilterButton.vue` accepts a translated `label` and an `icon`. Omit both for Filter. For other actions, describe the active dot with a translated `activeDescription`.
- `inputs/STDropdown.vue` uses `label` as its accessible name. The story also shows this label above the control. Pass `options` instead of `option` elements when an option needs a description, icon or image: they open in an `STMenu`, or in a bottom sheet on phones. `searchable` adds a search field above a long list. `iconOnly` shows only the icon of the chosen option, for a narrow dropdown next to another field.
  `variant="pill"` looks like an `STFilterPill` and is as wide as the selected option, for a choice inside a list row.
  The native select lies invisibly on top, so phones open their own picker. It takes `option` elements, not `options`.
- `overlays/usePositionableSheet.ts` presents a view below the clicked element, or in a bottom sheet on phones. `STDropdown` opens its `options` with it. In the apps, use `usePositionableSheet` of `@stamhoofd/components`, which also loads async views first.
- In an `STInputBox`, pass the `id` of its slot to `STDropdown`, so the visible label names the select. With `options`, also pass `label`.
- **Inputs/STSearchBar → With Filter And Display** shows the two table buttons. To try the menu and the table, enable **Lijstweergave voor tabellen** in **Experimenten** and open **Weergave** in a webshop’s orders.

### Table selection and context actions

Use [STTableRow](http://localhost:6006/?path=/story/layout-sttablerow--selected)
for a list with separate selection and row actions. Place adjacent rows directly next to each other
inside the same inset as STTableGroupHeader. Pass non-interactive content through the default slot.
Set `label` for the action and `selectionLabel` for the checkbox. Bind `v-model:selected`, handle `range` in the parent and pass `contextual` until the menu closes.
The row emits the original click and contextmenu events. Prevent the native menu when replacing it.

Use `actions/STButton.vue` with `variant="icon"` for a labelled icon-only action. Call `open(event)` on
`overlays/STContextMenu.vue` from that button or a contextmenu listener. Supply an accessible
label and actions with stable IDs, translated labels and icons. Handle `select` by ID.
Set the row’s actions before calling `open(event)`. Only highlight rows with actions and clear
the highlight on `close`. An empty menu stays hidden and emits no `close` event when opened.
