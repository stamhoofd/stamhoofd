# Security keys in the browser

Functions and hooks to add security keys and to open data that is encrypted for them. This package has no
views: those are in `security-keys` in `@stamhoofd/components`. The cryptography is in
[`@stamhoofd/encryption`](../../../shared/encryption/README.md). The server encrypts, with `EncryptedDataService`.

## Decrypt

```ts
const { data, error, state, unlock } = useDecryptedItem(() => ({ item, ciphertext }));
```

`data` holds the decrypted bytes. It is null until a key is unlocked, and fills on its own when the session already has
an unlocked key. Otherwise call `unlock()` from a button, or show `SecurityKeyUnlockPrompt`.

`SecurityKeyUnlockPrompt` asks the user to touch a key and shows that it waits, that the touch was cancelled, or why it
failed. A feature with its own button calls `unlock()` from the click: Safari only allows the
touch after a user action. It returns null when the user cancels.

One touch asks every active key the user can unlock here (`GET /encryption-keys/unlock-data`) at once, and opens the private key of the key that
answered. The PRF output is wiped right after.

The unlocked key is kept in memory for the session, until the page reloads, the user logs out or another user signs in.
Every session has its own, so switching to another organization asks a new touch. `lock()` forgets it earlier.

`item` holds the wrapped keys that the feature got from `EncryptedDataService.getItemKeys()`, `ciphertext` the bytes that
the feature stored.

| Error code                      | When                                                                 |
| ------------------------------- | -------------------------------------------------------------------- |
| `no_security_key_to_unlock`     | No active key this user can unlock on this domain.                   |
| `security_key_unsupported`      | No WebAuthn, or the touched authenticator or the browser has no PRF. |
| `security_key_wrong_domain`     | The page is not on the domain of the security keys.                  |
| `security_key_unlock_failed`    | The touched key does not open its private key.                       |
| `security_key_cannot_open_item` | The item has no wrap for the unlocked key. Another key may open it.  |
| `encrypted_item_unreadable`     | The item was changed, or does not belong to this data id or level.   |

## Approve a pending key

Only the first key of a level is active right away. A later key is pending: nothing is encrypted for it until an active
key approves it. `useApproveSecurityKey(runFresh)` does that with one touch of an active key, which both proves access to that key
(the server verifies it) and opens its private key. The browser then wraps the keys of all existing items for the pending
key (`GET /encryption-keys/@id/wraps`) and sends them with `POST /encryption-keys/@id/approve`. When items were added in
the meantime (`encrypted_data_changed`), it does so again without another touch.

A key of the platform can approve a key of an organization, for an organization that lost its keys. It returns null when
the user cancels.

## Tests

```bash
pnpm stam test security-keys
```

The tests run in Chromium with real Web Crypto and mock WebAuthn and the server (`tests/securityKeys.ts`).
