/**
 * Verifies detached PDF signatures in browsers and on servers using a caller-supplied
 * trust policy or the bundled FOD Justitie policy. Callers use the verified signing
 * time and certificate path to check document age and certificate revocation.
 *
 * @packageDocumentation
 */

export { verifyPdfFromFodJustitie } from './FodJustitie.js';
export { FOD_JUSTITIE_SIGNATURE_POLICY, GLOBALSIGN_DOCUMENT_SIGNING_ROOT_R45_PEM } from './FodJustitieSignaturePolicy.js';
export { locatePdfSignature, unreadableSignature } from './PdfSignatureLocator.js';
export type { LocatedPdfSignature } from './PdfSignatureLocator.js';
export type { PdfSignaturePolicy } from './PdfSignaturePolicy.js';
export { verifyPdfSignature } from './verifyPdfSignature.js';
export type { VerifiedPdfSignature } from './verifyPdfSignature.js';
