# Security keys in the browser

How a feature encrypts data for the security keys of its level and opens it again. The cryptography is in
[`@stamhoofd/encryption`](../../../../../shared/encryption/README.md), the storage of the wraps in
`EncryptedDataService` on the API.

## Encrypt

```ts
import { storeEncrypted } from '@stamhoofd/components/security-keys/encryptForSecurityKeys.ts';

const response = await storeEncrypted({
    context,
    data, // bytes, at most 20 MB
    store: (item: EncryptedItem) => context.authenticatedServer.request({ method: 'POST', path: '/feature', body: item, ... }),
});
```

`encryptForSecurityKeys({ context, data })` fetches `GET /encryption-keys/public` for the level of the session (the
organization in scope with the platform keys, or the platform), picks a new lowercase UUID as `dataId` and returns an
`EncryptedItem`. `storeEncrypted` calls it and sends the item with `store`. When the server answers
`encryption_keys_changed`, it encrypts again with a new `dataId` and sends once more.

| Error code                         | When                                                           |
| ---------------------------------- | -------------------------------------------------------------- |
| `no_active_encryption_key`         | The level has no active security key of its own.               |
| `data_too_large`                   | More than 20 MB, checked before anything is fetched.           |
| `encryption_unsupported_algorithm` | A key uses an algorithm this version of the app does not know. |

## Decrypt

```vue
<SecurityKeyUnlockPrompt v-if="!privateKey" />
```

```ts
const { privateKey } = useSecurityKeyUnlock();
watchEffect(async () => {
    if (privateKey.value) {
        text.value = new TextDecoder().decode(
            await decryptEncryptedItem({ item, privateKey: privateKey.value }),
        );
    }
});
```

`SecurityKeyUnlockPrompt` asks the user to touch a key and shows that it waits, that the touch was cancelled, or why it
failed. A feature with its own button calls `useSecurityKeyUnlock().unlock()` from the click: Safari only allows the
touch after a user action. It returns null when the user cancels.

One touch asks every active key the user can unlock here (`GET /encryption-keys/unlock-data`) at once, each with its own
PRF salt, and opens the private key of the key that answered. The PRF output is wiped right after.

The unlocked key is kept in memory for the session, until the page reloads, the user logs out or another user signs in.
Every session has its own, so switching to another organization asks a new touch. `lock()` forgets it earlier.

`decryptEncryptedItem` takes an `EncryptedItem`, or `EncryptedItemKeys` with the ciphertext bytes when the feature serves
the ciphertext in another way.

| Error code                      | When                                                                 |
| ------------------------------- | -------------------------------------------------------------------- |
| `no_security_key_to_unlock`     | No active key this user can unlock on this domain.                   |
| `security_key_unsupported`      | No WebAuthn, or the touched authenticator or the browser has no PRF. |
| `security_key_wrong_domain`     | The page is not on the domain of the security keys.                  |
| `security_key_unlock_failed`    | The touched key does not open its private key.                       |
| `security_key_cannot_open_item` | The item has no wrap for the unlocked key. Another key may open it.  |
| `encrypted_item_unreadable`     | The item was changed, or does not belong to this data id or level.   |

## Tests

```bash
pnpm stam test components security-keys
```

The tests run in Chromium with real Web Crypto and mock WebAuthn and the server (`tests/helpers/securityKeys.ts`).
