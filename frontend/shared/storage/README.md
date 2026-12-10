# Frontend storage

Use `@stamhoofd/frontend-storage` to save and retrieve strings locally in the browser or mobile app. Use `Storage` rather than calling `localStorage` directly so app bootstrap can choose the storage adapter.

## How do I save and reset a preference?

Use `Storage.keyValue` for preferences that can fall back to a default if the saved value is missing. For example, save the IDs of collapsed sections in the dashboard menu:

```ts
import { Storage } from '@stamhoofd/frontend-storage/Storage';

const key = 'collapsed-dashboard-menu';
await Storage.keyValue.setItem(key, JSON.stringify(['members', 'settings']));

// On the next visit:
const saved = await Storage.keyValue.getItem(key);
const collapsedSections = saved === null ? [] : JSON.parse(saved) as string[];

// When the user resets the menu:
await Storage.keyValue.removeItem(key);
```

Use `collapsedSections` to restore which sections were collapsed. After a reset, the next read returns `null`, so the example falls back to an empty list. Storage only handles strings; the caller encodes and decodes structured values. See the [local storage guide](../../../contributing/frontend/local-storage.md) for an example with versioned data.

## Which storage role should I use?

Use `keyValue` for preferences and caches and `secure` for session data such as access tokens. See [`Storage`](src/Storage.ts) for the available roles.

In the browser, all roles share the same `localStorage` keys. Choose keys that do not collide across roles. `secure` does not encrypt values in the browser. Mobile bootstrap replaces `secure` and `keychain` with Capacitor Preferences adapters; it leaves `keyValue` on the browser adapter. See the [frontend services guide](../../../contributing/frontend/services.md) for when to install replacements.

## Tests

Run `stam test components Storage.test` to check reads, writes, removal, and adapter replacement.
