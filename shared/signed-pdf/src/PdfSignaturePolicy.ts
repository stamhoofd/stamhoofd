/**
 * Defines which signer, trust path and input size the caller can choose.
 * Signature formats and cryptographic algorithms remain fixed by the verifier.
 *
 * @module
 */

/** Trusted inputs supplied independently of the PDF. Keep them stable until verification settles. */
export interface PdfSignaturePolicy {
    /** Exact value required in the signer certificate's organizationIdentifier (OID 2.5.4.97). */
    signerOrganizationIdentifier: string;

    /** Single PEM-encoded root certificate whose public key must match `trustAnchorSpkiHash`. */
    trustAnchorPem: string;

    /** Base64 SHA-256 over the SubjectPublicKeyInfo of the trust anchor. */
    trustAnchorSpkiHash: string;

    /**
     * Base64 SHA-256 SPKI hashes of the intermediates the validated path has to go through, in any
     * order. The path's intermediates must be exactly this set, so a valid certificate issued under
     * another CA under the same anchor is still rejected.
     */
    intermediateSpkiHashes: readonly string[];

    /** Inclusive size limit in bytes, checked before parsing the in-memory input. */
    maximumFileSize: number;
}
