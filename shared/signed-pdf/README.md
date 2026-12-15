# PDF signatures

Use `@stamhoofd/signed-pdf` to check who signed a PDF and whether it has changed since signing. It uses WebCrypto and runs in the browser and on the backend.

## What does a successful check tell me?

For a Belgian judicial record extract (*uittreksel uit het strafregister*), pass the original PDF bytes to `verifyPdfFromFodJustitie`:

```ts
import { verifyPdfFromFodJustitie } from '@stamhoofd/signed-pdf';

const { signedAt, certificatePath } = await verifyPdfFromFodJustitie(pdfBytes);
```

`pdfBytes` is a `Uint8Array`. If the call succeeds, the signature matches the document and the signer’s certificate meets the FOD Justitie policy. The result contains:

- `signedAt`: the time the signer recorded in the signature. The verifier checks the certificate chain as of that time. It allows up to five minutes of clock difference if the signing time is in the future.
- `certificatePath`: the certificates the verifier used, starting with the signer and ending with the root certificate trusted by the policy.

If the file fails verification, the call rejects with a `SimpleError`. Its `human` message explains the problem without naming the expected signer.

## What does the caller still need to check?

- **Document content and age.** A valid signature does not establish that the file is the required extract, belongs to the member, or is recent enough to accept. Use [`@stamhoofd/judicial-record-check`](../judicial-record-check/README.md) for those checks.
- **Certificate revocation.** Verify the original bytes again on the backend. Use the `certificatePath` from that verification for the [server-side revocation check](../../backend/shared/certificate-revocation/README.md).
- **Upload size.** Enforce the upload limit before reading the file into memory. The verifier checks `maximumFileSize` after it receives the bytes.

For a different signer, call `verifyPdfSignature(pdfBytes, policy)` with a trusted [signature policy](src/PdfSignaturePolicy.ts) for that organization. The only policy bundled with this package is `FOD_JUSTITIE_SIGNATURE_POLICY`.

## Tests

Run `stam test signed-pdf`. The tests generate their own certificates and signed PDFs with [`SignedPdfBuilder`](src/testing/SignedPdfBuilder.ts). The revocation tests reuse the same builder.
