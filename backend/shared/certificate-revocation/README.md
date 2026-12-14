# @stamhoofd/certificate-revocation

Checks that the certificates behind a digital signature have not been withdrawn. Use it on the
backend, right after a signature check passed.

```ts
import { assertChainNotRevoked } from '@stamhoofd/certificate-revocation';
import { FOD_JUSTITIE_SIGNATURE_POLICY, verifyPdfSignature } from '@stamhoofd/signed-pdf';

const { certificatePath } = await verifyPdfSignature(bytes, FOD_JUSTITIE_SIGNATURE_POLICY);

await assertChainNotRevoked(certificatePath);
```

The call resolves when no certificate in the path was revoked. Otherwise it throws a `SimpleError`:

| Code                     | Status | Meaning                                                                                         |
| ------------------------ | ------ | ----------------------------------------------------------------------------------------------- |
| `certificate_revoked`    | 400    | A certificate was withdrawn. The document cannot be accepted.                                   |
| `revocation_unavailable` | 500    | An authority did not give a usable answer. Nothing is wrong with the document; try again later. |

`certificatePath` has to be the path the signature check answered with: the signer first, the trust
anchor last, each certificate as DER bytes. Do not build one from the certificates inside a file. Those are not covered by the
signature, so a file can hold certificates that had nothing to do with signing it.

## Why this exists

A signature is mathematics: it stays valid forever. When a signer's private key is stolen, the
certificate authority **revokes** the certificate, but every signature made with the stolen key still
verifies. The only way to find out is to ask the authority. That is a network request, which is why
this is a separate backend package and not part of
[`@stamhoofd/signed-pdf`](../../../shared/signed-pdf/README.md), which also runs in the browser.

## How an authority is asked

Each certificate names the urls where its status can be asked. There are two ways:

- **OCSP**: one request about one certificate, with a small signed answer. Tried first.
- **CRL** (revocation list): one signed file listing everything the authority revoked. Used when OCSP
  gave no usable answer. Lists are large, so they are cached in memory until they expire, for at most
  a day.

Every certificate in the path is checked against the next one as its issuer. The trust anchor itself
is not looked up: it is pinned in the code, and no authority stands above it to ask.

## What makes an answer usable

An answer is believed only when all of this holds. Otherwise the status counts as not established,
which ends in `revocation_unavailable`.

- **It is signed by the issuer** of the certificate, or by a responder the issuer delegated, and it
  is about the certificate that was asked for.
- **It is current.** An answer dated in the future or past its own expiry says nothing. One without
  an expiry is believed for a day. A "good" from before a revocation is the one answer that must not
  outlive it.
- **It is an answer to our question.** Every OCSP request carries a random nonce, and a responder
  that echoes one has to echo ours.
- **A list is complete.** A list may say it holds only some revocation reasons, only authorities, one
  distribution point of several, or only changes since an earlier list. A certificate missing from
  such a list is not thereby good.

One revoked certificate anywhere in the path rejects the document. So does a status that could not
be established: the alternative is accepting a signature that was not fully checked.

## Network safety

The urls come out of certificates, so they are treated as untrusted input even though the path is
pinned: http and https only, no IP addresses, no names of our own network, no redirects, a 5 second
timeout and a limit on how much is read. A public name that resolves to an internal address is not
caught here.

## References

- [RFC 6960](https://www.rfc-editor.org/rfc/rfc6960): OCSP, including who may sign an answer
  (section 4.2.2.2).
- [RFC 8954](https://www.rfc-editor.org/rfc/rfc8954): the OCSP nonce.
- [RFC 5280, section 5](https://www.rfc-editor.org/rfc/rfc5280#section-5): revocation lists, and
  [section 6.3](https://www.rfc-editor.org/rfc/rfc5280#section-6.3) on when a list says enough about
  a certificate.

## Tests

`stam test certificate-revocation`. The suite builds its own certificates, OCSP responses and
revocation lists and answers requests from a stub, so no test touches the network.

`assertChainNotRevoked` takes no client or cache argument: the public function holds nothing that
only a test would use. Tests that need the stub call the internal functions directly.
