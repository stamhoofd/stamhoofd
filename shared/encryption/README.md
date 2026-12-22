# @stamhoofd/encryption

Encrypts data for the holders of security keys (passkeys or hardware keys). The browser and the
server use the same code to encrypt. Only a browser with a security key can decrypt, because the
private key is stored encrypted with a secret that only the security key gives.

The package runs on Web Crypto and [`@hpke/core`](https://github.com/dajiaji/hpke-js) only. It does
not depend on the DOM, on Node built-ins or on other Stamhoofd packages, and it does not do the
WebAuthn ceremonies: the caller passes the PRF output it got from `navigator.credentials`.

## Usage

```ts
import {
    createKeyPair,
    decodeBase64Url,
    decryptItem,
    encryptItem,
    EncryptionAlgorithm,
    generatePrfSalt,
    rewrapKeys,
    unlockPrivateKey,
} from '@stamhoofd/encryption';

// 1. Add a security key (browser). The salt goes into the WebAuthn PRF extension
//    as decodeBase64Url(prfSalt); prfOutput is the 32 bytes the security key returns.
const prfSalt = generatePrfSalt();
const stored = await createKeyPair(prfOutput, EncryptionAlgorithm.P521HkdfSha512Aes256Gcm);
// The server stores prfSalt and stored: { algorithm, publicKey, encryptedPrivateKey }.
// It first checks the public key with validatePublicKey(publicKey, algorithm), so a broken key
// cannot make every later encryption for its level fail.

// 2. Encrypt (browser or server), for every active public key of the level.
const { ciphertext, wrappedKeys } = await encryptItem({
    data, // bytes, at most MAX_DATA_LENGTH (20 MB)
    organizationId, // null for platform data
    dataId, // the id the item is stored under
    recipients: [{ keyId, algorithm, publicKey }],
});
// wrappedKeys has exactly one { keyId, algorithm, wrappedKey } per recipient. Store all three.

// 3. Unlock once per page load (browser), after a touch of the security key.
const privateKey = await unlockPrivateKey({ keyId, ...stored }, prfOutput);

// 4. Decrypt (browser), with the wrapped key of the unlocked key.
const data = await decryptItem({
    ciphertext,
    organizationId,
    dataId,
    wrappedKey: wrappedKeys.find((wrap) => wrap.keyId === privateKey.keyId),
    privateKey,
});

// 5. Approve a pending key (browser): make existing items readable for its public key.
const newWrappedKeys = await rewrapKeys({
    privateKey,
    wrappedKeys: [{ dataId, keyId, algorithm, wrappedKey }], // the wraps of the unlocked key
    recipient: { keyId: pendingKeyId, algorithm, publicKey: pendingPublicKey },
});
```

A hardware key never returns the PRF output when a credential is created, only when it is used,
and some passkey providers do the same. Adding such a key takes a second touch: an assertion with
the credential that was just created, with the same `userVerification`. When that second touch
fails or is cancelled, the authenticator has the credential but the server never stores it:

- A passkey provider (such as iCloud Keychain or Google Password Manager) keeps it in its list. A
  browser with the WebAuthn Signal API can ask the provider to remove it
  (`PublicKeyCredential.signalUnknownCredential`).
- A hardware key has no such API. The credential is not discoverable (`residentKey: 'discouraged'`),
  so most hardware keys store nothing for it: its private key is inside the credential id. A key
  that stores it anyway keeps it until the user removes it with the tool of the key's maker.

Either way the credential cannot open anything. Let the user retry the second touch with the same
credential instead of starting over, so a failed touch does not leave a credential behind.

All functions throw an `EncryptionError` with a `code`:

| Code                    | Meaning                                                                      |
| ----------------------- | ---------------------------------------------------------------------------- |
| `invalid_input`         | A parameter is missing, malformed or has the wrong length.                   |
| `unsupported_algorithm` | Unknown algorithm id or ciphertext version: the client is probably outdated. |
| `data_too_large`        | More than 20 MB.                                                             |
| `decryption_failed`     | Wrong key, wrong organisation, data or key id, or a changed stored value.    |

Strings (`publicKey`, `encryptedPrivateKey`, `wrappedKey`, the PRF salt) are base64url without
padding. The ciphertext is binary.

## In Stamhoofd

A feature stores the ciphertext and the `dataId` of an item itself. The API stores the wraps, one
for every active key of the level (and of the platform for an organization), through
`EncryptedDataService` in `backend/app/api/src/services/EncryptedDataService.ts`:

- Encrypt in the browser: fetch `GET /encryption-keys/public` (no authentication), encrypt for all
  `keys` with `organizationId` of the response, and send an `EncryptedItem` to the endpoint of the
  feature. That endpoint calls `EncryptedDataService.store()`, in the transaction that stores the
  ciphertext. `encryption_keys_changed` means: fetch the public keys again and encrypt again.
- Encrypt on the server, only when the data reaches the server in plain text anyway:
  `EncryptedDataService.encrypt()` returns the `dataId` and the ciphertext.
- Decrypt: the endpoint of the feature returns the ciphertext with
  `EncryptedDataService.getItemKeys()`, which only contains the wraps of the keys the administrator
  can unlock in the scope of the request. The browser gets those keys from
  `GET /encryption-keys/unlock-data`, asks the PRF output of one of them and unlocks it.

## Algorithms

Every key has an algorithm id, and every wrapped key has the id it was made with. Both are stored in
their own column, next to `publicKey` and next to `wrappedKey`. `wrappedKey` itself does not contain
the id. The id of a wrapped key selects how it is opened and is authenticated: a wrapped key that is
stored with another id than the one it was made with does not open.

Ids are integers from 1 to 65535. Only the ids in this table are valid; 0 is never assigned, and any
other value gives `unsupported_algorithm`.

| Id  | `EncryptionAlgorithm`     | Key pair   | Wrapped key                                                                       | Private key at rest                                            |
| --- | ------------------------- | ---------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 1   | `P521HkdfSha512Aes256Gcm` | ECDH P-521 | HPKE (RFC 9180) base mode: DHKEM(P-521, HKDF-SHA512), HKDF-SHA512 and AES-256-GCM | AES-256-GCM, key from HKDF-SHA512 over the WebAuthn PRF output |

To add an algorithm (for example a hybrid post-quantum KEM), add an id and a second `KeyAlgorithm` in
`src/algorithms.ts`. Never reuse or renumber an id. Existing keys and wrapped keys keep working, and
one item can be wrapped for keys of different algorithms, so nobody has to add their key again.

The data itself has its own version, the first byte of the ciphertext:

| Version | Data encryption                                                             |
| ------- | --------------------------------------------------------------------------- |
| 1       | AES-256-GCM, one shot, random key and nonce per item, with a key commitment |

### Formats

| Value                 | Bytes                                                                     |
| --------------------- | ------------------------------------------------------------------------- |
| `ciphertext`          | `version (1) ‖ commitment (32) ‖ nonce (12) ‖ AES-GCM ciphertext and tag` |
| `wrappedKey`          | `HPKE encapsulated key (133) ‖ HPKE ciphertext (48)`, for algorithm 1     |
| `publicKey`           | Uncompressed P-521 point (133)                                            |
| `encryptedPrivateKey` | `nonce (12) ‖ AES-GCM ciphertext and tag of the PKCS #8 private key`      |

### What is bound to what

Decrypting fails when any of these differ from what was used to encrypt.

| Value                 | Associated data                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `ciphertext`          | Ciphertext version, organisation id (or `null`) and data id                                 |
| `wrappedKey`          | Data id and key id (HPKE `aad`), algorithm id (HPKE `info`), and the recipient's public key |
| `encryptedPrivateKey` | Algorithm id and the public key of the pair                                                 |

Identifiers are compared as exact strings and encoded with their length, so use one spelling of an id
everywhere (for example lowercase UUIDs).

## Security properties and limits

- Read access to the server, the storage, the database or a backup is not enough to read data: the
  private keys are stored encrypted, and only a security key gives the secret that opens them.
- The server can encrypt but not decrypt. Whoever encrypts can still hand in a wrapped key that
  nobody can open: the server cannot check that a wrapped key belongs to the ciphertext.
- Every recipient that can open an item reads the same data. AES-GCM alone does not guarantee
  this: one ciphertext can be made to open with two keys. The data key is therefore split with
  HKDF-SHA512 into the AES key and a 32-byte commitment in the ciphertext, and decrypting fails
  when the wrapped key gives a data key with another commitment.
- Not protected: write access to the server or the database. Whoever can change the list of public
  keys or the frontend code can read new data. Public keys are not signed.
- Not post-quantum: P-521. The algorithm id allows a later move to a hybrid scheme.
- A removed key still opens old backups. Removing a key only deletes its wrapped keys; the data is
  not encrypted again.
- No recovery inside this package: without a private key that has a wrapped key, the data is lost.
- Items are encrypted in one piece, at most 20 MB.
- An unlocked private key cannot be exported from Web Crypto, but code that runs in the page can use
  it while the page is open.
- Key material never appears in errors, and the package logs nothing.

## Development

```bash
pnpm stam test encryption
pnpm stam check lint encryption
```

The tests include the RFC 9180 test vector for this HPKE suite (appendix A.6.1).
