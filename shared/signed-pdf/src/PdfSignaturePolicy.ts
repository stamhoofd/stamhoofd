/**
 * Defines which signer and certificate path {@link verifyPdfSignature} trusts
 * for a given type of document. Certificates embedded in the PDF must lead
 * to the root configured here.
 */
export interface PdfSignaturePolicy {
    /** The signer's certificate must contain this exact organization identifier (OID 2.5.4.97). */
    signerOrganizationIdentifier: string;

    /** The PEM-encoded root certificate trusted by this policy. */
    trustAnchorPem: string;

    /** The expected SHA-256 hash of the root certificate's SubjectPublicKeyInfo, encoded in Base64. */
    trustAnchorSpkiHash: string;

    /**
     * The public key hashes of the required intermediate certificates, in the same
     * format as `trustAnchorSpkiHash`. The chain must contain exactly these
     * intermediates. Their order in this list does not matter.
     */
    intermediateSpkiHashes: readonly string[];

    /** The largest PDF to accept, in bytes. Verification checks this before parsing the file. */
    maximumFileSize: number;
}
