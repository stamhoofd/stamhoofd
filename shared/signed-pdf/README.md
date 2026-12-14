# @stamhoofd/signed-pdf

Checks that a PDF was digitally signed by the organization you expect, and that nobody changed it
afterwards. Use it when someone uploads an official document and you need to know it is the real
one. It runs in the browser and on the backend.

```ts
import { FOD_JUSTITIE_SIGNATURE_POLICY, verifyPdfSignature } from '@stamhoofd/signed-pdf';

// `bytes` is the uploaded file as a Uint8Array.
const { signedAt, certificatePath } = await verifyPdfSignature(
    bytes,
    FOD_JUSTITIE_SIGNATURE_POLICY,
);
```

The second argument is the policy: which signer to accept. With `FOD_JUSTITIE_SIGNATURE_POLICY` the
call resolves when the file is an unmodified extract signed by FOD Justitie (a Belgian
_uittreksel uit het strafregister_). Anything else throws a `SimpleError` whose `human` message can
be shown to the person who uploaded the file.

- `signedAt` is when the document was signed. Use it to decide whether the document is recent
  enough; this package sets no age limit, because that limit differs per caller.
- `certificatePath` is the chain of certificates that proved who signed, each as DER bytes. Pass it to
  [`@stamhoofd/certificate-revocation`](../../backend/shared/certificate-revocation/README.md) on the
  backend to check that none of them was withdrawn.

[`@stamhoofd/judicial-record-check`](../judicial-record-check/README.md) is the caller to read for a
complete example.

## A PDF signature in five sentences

You do not need more than this to use or review the package.

1. A signed PDF holds a **signature**: a block of data made with the signer's private key, over
   nearly all bytes of the file. Change one of those bytes and the signature no longer matches.
2. Next to the signature sits the signer's **certificate**: their public key, plus who they are (for
   an organization, among others its VAT number).
3. A certificate is itself signed by a **certificate authority**, whose certificate is signed by
   another, up to a **root**. That list is the **certificate path**.
4. Anyone can make a certificate that claims any name. So the signer is only believed when the path
   ends in a root that we wrote down in advance: the **trust anchor**.
5. Writing such values down in the code, instead of reading them from the file, is called
   **pinning**. A **policy** is the set of pinned values for one signer.

## What is checked

The `code` of the thrown `SimpleError` tells which question refused the file.

| Step | Question                                        | Codes                                                                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Is it a PDF of acceptable size?                 | `file_too_large`, `not_a_pdf`                                                                                                                                                                                                                                                     |
| 2    | Does it hold exactly one signature we can read? | `no_signature`, `multiple_signatures`, `multiple_signers`, `malformed_signature_dictionary`, `malformed_signature_container`, `unsupported_signature_format`, `signature_not_detached`, `unsupported_digest_algorithm`, `unsupported_signature_algorithm`, `missing_signing_time` |
| 3    | Does the signature cover the whole file?        | `incomplete_coverage`                                                                                                                                                                                                                                                             |
| 4    | Does the signature match those bytes?           | `invalid_signature`, `unexpected_signed_content_type`, `unexpected_signing_certificate`                                                                                                                                                                                           |
| 5    | Is the signing time believable?                 | `signed_in_the_future`, `certificate_expired_at_signing_time`                                                                                                                                                                                                                     |
| 6    | Does the path end in the pinned trust anchor?   | `untrusted_certificate_chain`, `unexpected_certificate_chain`                                                                                                                                                                                                                     |
| 7    | Is the signer the pinned organization?          | `signer_is_certificate_authority`, `unexpected_signer`                                                                                                                                                                                                                            |

Step 3 is the one people do not expect. A PDF can be extended by appending to it, and a signature
only covers the bytes that existed when it was made. A file with content added after the signature
still holds a valid signature, so the signature has to cover the file up to its last byte.

Only what real documents use is supported: one signature per file, RSA with SHA-256, and the
signature formats `ETSI.CAdES.detached` and `adbe.pkcs7.detached`. Everything else is refused rather
than half supported.

## What is not checked

- **Revocation.** A signature stays valid after the signer's key was stolen and withdrawn. Finding
  out needs a network request to the certificate authority, which cannot happen in a browser. Do it
  on the backend with `@stamhoofd/certificate-revocation`.
- **Age.** See `signedAt` above.
- **Content.** The text of the document is never read. That a file is authentic says nothing about
  what it states or whom it is about.
- **Upload size.** `maximumFileSize` is compared when the bytes are already in memory, so limit
  uploads before calling this.

When the check runs in the browser, run it again on the backend: a browser check only saves the user
a round trip.

## Accepting another signer

`FOD_JUSTITIE_SIGNATURE_POLICY` is the only policy this package holds. For another signer, write a
`PdfSignaturePolicy` and pass it yourself:

```ts
import { verifyPdfSignature } from '@stamhoofd/signed-pdf';
import type { PdfSignaturePolicy } from '@stamhoofd/signed-pdf';

const policy: PdfSignaturePolicy = {
    signerOrganizationIdentifier: 'VATBE-0123456789',
    trustAnchorPem: '-----BEGIN CERTIFICATE-----\n…',
    trustAnchorSpkiHash: '…',
    intermediateSpkiHashes: ['…'],
    maximumFileSize: 1024 * 1024,
};

const { signedAt } = await verifyPdfSignature(bytes, policy);
```

Take the values from a document you know to be real, and download the root from the certificate
authority itself. The hashes are the base64 SHA-256 of each certificate's public key:

```sh
openssl x509 -in certificate.pem -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64
```

The intermediates are pinned as well as the root, because one root signs for many authorities: a
valid certificate from another authority under the same root is still not the signer you expect.

## References

The checks follow these documents. Read them when a rule in the code looks arbitrary.

- [ISO 32000-1, section 12.8](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/PDF32000_2008.pdf):
  how a signature is stored in a PDF and which bytes it covers (step 2 and 3).
- [RFC 5652](https://www.rfc-editor.org/rfc/rfc5652): CMS, the format of the signature itself
  (step 4).
- [RFC 5035](https://www.rfc-editor.org/rfc/rfc5035): the signed attribute that names the signing
  certificate (`unexpected_signing_certificate`).
- [ETSI EN 319 122-1](https://www.etsi.org/deliver/etsi_en/319100_319199/31912201/): CAdES, the
  profile behind `ETSI.CAdES.detached`.
- [RFC 5280, section 6](https://www.rfc-editor.org/rfc/rfc5280#section-6): how a certificate path is
  validated (step 6).
- [ETSI EN 319 412-1, section 5.1.4](https://www.etsi.org/deliver/etsi_en/319400_319499/31941201/):
  the organization identifier, such as `VATBE-0123456789` (step 7).

## Tests

`stam test signed-pdf`. The suite generates its own certificates and signed PDFs with
`tests/helpers/SignedPdfBuilder.ts`. A real extract holds personal data, so none is committed.
