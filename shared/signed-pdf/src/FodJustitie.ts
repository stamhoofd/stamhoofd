import { FOD_JUSTITIE_SIGNATURE_POLICY } from './FodJustitieSignaturePolicy.js';
import type { VerifiedPdfSignature } from './verifyPdfSignature.js';
import { verifyPdfSignature } from './verifyPdfSignature.js';

/**
 * Checks the PDF signature using the bundled policy for FOD Justitie.
 * A successful check identifies the signer. It does not establish that the PDF
 * contains a judicial record extract. See {@link verifyPdfSignature} for the result and errors.
 */
export async function verifyPdfFromFodJustitie(bytes: Uint8Array): Promise<VerifiedPdfSignature> {
    return await verifyPdfSignature(bytes, FOD_JUSTITIE_SIGNATURE_POLICY);
}
