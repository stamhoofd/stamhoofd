/**
 * Which signer to accept. A signature that is valid but made by anyone else is rejected, so a policy
 * is what turns "this pdf is signed" into "this pdf is signed by them".
 *
 * Every value is pinned: taken from the signer's real certificates once, and committed. Nothing in
 * it is read from the file being verified.
 */
export interface PdfSignaturePolicy {
    /** Exact value required in the signer certificate's organizationIdentifier (OID 2.5.4.97). */
    signerOrganizationIdentifier: string;

    /**
     * The root certificate the signer's chain has to end in, PEM encoded. A root is self-signed, so
     * it is only trusted because it is listed here.
     */
    trustAnchorPem: string;

    /**
     * Base64 SHA-256 over the SubjectPublicKeyInfo (the public key) of the trust anchor. Has to match
     * `trustAnchorPem`: it guards against that certificate being swapped for another.
     */
    trustAnchorSpkiHash: string;

    /**
     * Base64 SHA-256 SPKI hashes of the intermediates the validated path has to go through, in any
     * order. The path's intermediates must be exactly this set, so a valid certificate issued under
     * another CA under the same anchor is still rejected.
     */
    intermediateSpkiHashes: readonly string[];

    /** The largest file accepted, in bytes. Checked before anything is parsed. */
    maximumFileSize: number;
}
