# View API’s

This guide describes API’s you can use in your views. For actual HTML/CSS helper classes and components, you can check out [View building blocks (inline components and classes)](building-blocks.md)

---

## Hooks

_Full API: `frontend/shared/components/src/hooks`_

Hooks are helpful small functions that you define in your setup hook of your component (**never use it anywhere else**). They are always prefixed with ‘_use_’.

The most commonly used hooks are:

**useOrganization / useRequiredOrganization**

Returns the current organization in scope. In Stamhoofd you can switch between multiple organizations. Some parts of the app have a scoped organization: e.g. the admin panel of a specific organization. Other parts don’t (always) have a scoped organization, such as the _platform portal_ or the _member portal_ when in platform mode (= Stamhoofd runs with shared members across all organizations).

The useOrganization hook, returns a **Ref** to the current organization, or null if there isn’t one in scope.

```typescript
const organization = useOrganization();

function clickButton() {
    alert(organization?.value.name);
}
```

**useContext**

Returns the current SessionContext — this contains data such as the currently logged in user. You’ll normally only use it for authentication checking of making requests in the frontend:

[Sending (authenticated) requests in the frontend](https://github.com/SimonBackx/simple-networking/blob/master/docs/requests.md)

[Permission checking in the frontend (authorization)](authorization.md)

**useUser**

Returns a ref to the currently logged in user (if any).

**useAuth**

Used for permission checking / authorization.

[Permission checking in the frontend (authorization)](authorization.md)

**usePatch, usePatchableArray, useEmitPatch…**

Helper hooks for patching data in the frontend.

```typescript
const props = defineProps<{
    organization: Organization;
}>();

const { patched, hasChanges, addPatch, patch } = usePatch(props.organization);

const name = computed({
    get: () => patched.value.name,
    set: (value) => {
        addPatch({ name: value });
    },
});
```

[Patching data](https://github.com/SimonBackx/simple-encoding/blob/master/docs/patching.md)

[Patching inside views](patching.md)

---

## Translations

[Translations](translations.md)

---

## Formatters

_Full API: `shared/utility/src/Formatter.ts`_

All formatting is defined in the Formatter class. They can be accessed everywhere in the views without having to import (most of them\*).

```html
<template>
    <div>{{ formatPrice(123) }}</div>
    <!-- € 1,23 -->
</template>
```

```typescript
import { Formatter } from '@stamhoofd/utility';

const formattedPrice = Formatter.price(123);
// € 1,23
```

All the available formatters are self-documented in the Formatter class.

\*The global available Formatters are defined in `frontend/vue.d.ts` and `frontend/shared/components/src/VueGlobalHelper.ts` — adjust if needed

---

## Context Menu’s

_Full API and options: `frontend/shared/components/src/overlays/ContextMenu.ts`_

![](../assets/view-apis/context-menu.png)

**Displaying a menu at the mouse position**

```typescript
const menu = new ContextMenu([
    [
        new ContextMenuItem({
            name: $t(`Delete this item`),
            action: () => {
                doDelete();
                return true;
            },
        }),
    ],
]);
await menu.show({ clickEvent: event });
```

**Displaying below a button**

```typescript
const menu = new ContextMenu([
    [
        new ContextMenuItem({
            name: $t(`Delete this item`),
            icon: 'trash',
            action: () => {
                doDelete();
                return true;
            },
        }),
    ],
]);
await menu.show({
    button: buttonHTMLElement,
    xPlacement: 'right',
    yPlacement: 'bottom',
});
```

**Deep menu’s**

```typescript
const menu = new ContextMenu([
    [
        new ContextMenuItem({
            name: $t(`Delete this item`),
            icon: "trash",
            action: () => {
                doDelete();
                return true;
            },
        }),
        new ContextMenuItem({
            name: $t(`Export...`),
            childMenu: new ContextMenu([
					    [
					        new ContextMenuItem({
					            name: $t(`Export to PDF`),
					            action: () => {
					                doExport();
					                return true;
					            },
					        }),
					        new ContextMenuItem({
					            name: $t(`Export to Excel`),
					            action: () => {
					                doExport();
					                return true;
					            },
					        }),
					    ],
					]);
        }),
    ],
]);
await menu.show({
		button: buttonHTMLElement,
		xPlacement: "right",
		yPlacement: "bottom"
});
```

---

## CenteredMessage

_Full API: `frontend/shared/components/src/overlays/CenteredMessage.ts`_

![](../assets/view-apis/confirmation.png)

```typescript
const trueOrFalse = await CenteredMessage.confirm('Are you sure?', 'Yes, confirm');
```

---

## Form errors

Call `useErrors()` in the form's setup to register its error box. A backend validation error with `field: 'name'` is claimed by the matching input. `STErrorsDefault` displays any errors that no input claimed:

```vue
<STErrorsDefault />
<STInputBox error-fields="name">
    <input v-model="name" />
</STInputBox>
```

Omit `:error-box` to use the nearest form registered with `useErrors()`. Pass a box only to display a different operation’s errors; pass `null` to disable the fallback. Field matching uses prefixes, so use specific paths such as `organization.name`.

Call `errors.clear()` when starting a new submission. See [frontend exception handling](../observability.md#frontend) for when to let failures propagate and when to recover with `errors.handle()`.

## Toasts

![](../assets/view-apis/toast.png)

Toasts are small messages that are displayed at the bottom right corner of the display. By default they disappear automatically.

**Auto hiding Toast**

```typescript
import { Toast } from '@stamhoofd/frontend-notifications/Toast';

Toast.info($t('Ter informatie')).show();
Toast.success($t('Opgeslagen')).show();
Toast.warning($t('Let op')).show();
Toast.error($t('Er is iets misgelopen')).show();
Toast.fromError(e).show();
```

**Manually hiding a Toast**

```typescript
const pending = new Toast($t('Downloaden...'), 'spinner').setHide(null);
pending.show();

//

// ...
pending.hide();
```

The same API works outside Vue setup without component context. Import `ToastButton` from the same module to create a button for `setButton(...)`. Creation does not display a toast until `show()` is called; shown toasts remain visible after the calling component unmounts unless explicitly hidden or automatically dismissed (8 seconds by default, `setHide(null)` disables this).

The old `Toast`, `ToastButton`, and `ToastListener` imports from `components/overlays/Toast` are deprecated but continue to work. Only the import path needs to change. Migrate them when touching a caller, rather than changing unrelated files.

_Full API: `frontend/shared/notifications/src/Toast.ts`_

---

## Tooltips

When hovering an element for some times with your mouse, you can display a tooltip.

![](../assets/view-apis/tooltip.png)

```typescript
<div v-tooltip="'Hello world'">
	Hello
</div>
```
