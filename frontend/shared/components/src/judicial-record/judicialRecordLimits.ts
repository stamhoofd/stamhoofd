/**
 * An extract from FOD Justitie is a one or two page text pdf, so anything larger is never the
 * original. The same cap the upload endpoint applies, so the control step can refuse a file in the
 * browser rather than spend a member's upload on something that is refused on arrival.
 */
export const JUDICIAL_RECORD_MAX_PDF_SIZE = 5 * 1024 * 1024;

/**
 * The month the member is told about when they request an extract. The same number the upload
 * endpoint uses, so the browser cannot approve of an age the backend is about to refuse.
 */
export const JUDICIAL_RECORD_MAX_AGE_IN_DAYS = 31;

/** The extract only gets a column next to the view while this much room is left for the view (see PreviewPanel). */
export const JUDICIAL_RECORD_MIN_VIEW_WIDTH = 500;
