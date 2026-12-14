/**
 * Selects the Belgian justice department’s signing policy for callers checking judicial
 * records. The shared verifier performs all signature and certificate checks.
 *
 * @module
 */

import { FOD_JUSTITIE_SIGNATURE_POLICY } from './FodJustitieSignaturePolicy.js';
import type { VerifiedPdfSignature } from './verifyPdfSignature.js';
import { verifyPdfSignature } from './verifyPdfSignature.js';

/**
 * Verifies that `bytes` is an unmodified pdf signed by FOD Justitie, the signer of a Belgian
 * *uittreksel uit het strafregister*. Returns the signing time and validated path from
 * `verifyPdfSignature`. Rejects invalid documents and inputs over 1 MiB with a `SimpleError`.
 */
export async function verifyPdfFromFodJustitie(bytes: Uint8Array): Promise<VerifiedPdfSignature> {
    return await verifyPdfSignature(bytes, FOD_JUSTITIE_SIGNATURE_POLICY);
}
