# PDF signatures

Use `@stamhoofd/signed-pdf` to check that one detached signature covers the PDF and
belongs to an organization you trust. You get the signer’s stated signing time and
the validated certificate path, ordered from signer to trust anchor. The verifier
doesn’t read the document’s contents, decide how old it may be or check revocation.
Repeat verification on the server and use the returned path for revocation checks.

## Verify a PDF

The browser and backend both need WebCrypto and Stamhoofd’s `$t` for error messages.
This example uses a [synthetic chain and PDF](src/testing/SignedPdfBuilder.ts) so
you can try verification without a real person’s judicial record.

```ts
import { verifyPdfSignature } from '@stamhoofd/signed-pdf';
import {
    createSignedPdf,
    createTestChain,
} from '@stamhoofd/signed-pdf/testing/SignedPdfBuilder.js';

const chain = await createTestChain();
const bytes = await createSignedPdf({ chain, signedAt: new Date('2026-11-02T17:02:46Z') });
const { signedAt, certificatePath } = await verifyPdfSignature(bytes, chain.policy);

console.log(signedAt.toISOString()); // 2026-11-02T17:02:46.000Z
console.log(certificatePath.length); // 3: signer, intermediate, root
```

The [first two verification tests](tests/verifyPdfSignature.test.ts) check the time
and the public keys in that order. For real uploads, supply the original `Uint8Array`
and a [policy](src/PdfSignaturePolicy.ts) from trusted configuration, independent of
the upload. For Belgian _uittreksels uit het strafregister_, use
`await verifyPdfFromFodJustitie(bytes)` from the package root. It selects
[`FOD_JUSTITIE_SIGNATURE_POLICY`](src/FodJustitieSignaturePolicy.ts), including a
1 MiB limit. Enforce upload limits before buffering: verification starts in memory.

## Handling failures

An edited PDF can still have the right byte ranges. If a signed byte changed,
verification rejects with a `SimpleError` whose code is `invalid_signature`.
Show its `human` message and ask for the original file. An appended update can
instead fail earlier with `incomplete_coverage`. Neither failure returns a path.
Treat unexpected errors such as a malformed trust anchor as configuration or
runtime problems. Signing times up to five minutes ahead are allowed for clock drift.

## How it works

1. [`verifyPdfSignature`](src/verifyPdfSignature.ts) checks the size, then
   [`locatePdfSignature`](src/PdfSignatureLocator.ts) scans the raw bytes. Decoding
   the PDF as text could shift offsets. The two ranges must cover the file except
   for the `/Contents` hex string. The [locator tests](tests/PdfSignatureLocator.test.ts)
   cover gaps and appended bytes.
2. The verifier requires one signer and **detached** CMS data. Otherwise PKI.js
   could verify embedded content instead of the ranges just collected. It checks
   the RSA/SHA-256 signature over those ranges and the signed attributes.
   [`checkSigningCertificateAttribute`](src/EssSigningCertificate.ts) checks the
   signer certificate hash when present. Only after verification can the caller
   rely on the time extracted by `readSigningTime`.
3. The verifier validates the chain at that time, then compares the root and exact
   intermediate key pins using [`getSpkiHash`](src/Certificates.ts). The signer
   must be an end entity with one matching organization identifier. The result
   contains the validated path, not the PDF’s untrusted list of certificates.

For a change to which bytes can be verified, start with the attached-content check
in `verifyPdfSignature` and the test `rejects a signature container that carries
attached content` in [the verification suite](tests/verifyPdfSignature.test.ts).
Run `stam test signed-pdf` from the repository root.
