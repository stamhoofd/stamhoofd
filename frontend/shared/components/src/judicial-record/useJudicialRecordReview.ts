import type { Decoder } from '@stamhoofd/common-encoding';
import type { JudicialRecordReviewAction, MembersBlob } from '@stamhoofd/structures';
import { JudicialRecordReviewView, MembersBlob as MembersBlobStruct } from '@stamhoofd/structures';
import { useContext } from '../hooks/useContext';
import { useRequestOwner } from '../hooks/networking/useRequestOwner';

/**
 * How old an extract may be on the day a reviewer looks at it. Wider than the month a delivery gets, so an
 * extract delivered in time can wait for a reviewer, but not without end.
 */
export const JUDICIAL_RECORD_MAX_AGE_AT_REVIEW_IN_DAYS = 90;

/**
 * Downloads the extract a member delivered, for a reviewer to look at: encrypted, with the keys that open it on
 * the `JudicialRecordReviewView`.
 */
export function useJudicialRecordDocument() {
    const context = useContext();
    const owner = useRequestOwner();

    return async function fetchJudicialRecordDocument(memberId: string): Promise<Uint8Array<ArrayBuffer>> {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/members/${encodeURIComponent(memberId)}/judicial-record/document`,
            responseType: 'arraybuffer',
            shouldRetry: false,
            owner,
        });

        return new Uint8Array(response.data as ArrayBuffer);
    };
}

/** What was decided about this member's extract before, and by whom. Only a reviewer may read it. */
export function useJudicialRecordReviewView() {
    const context = useContext();
    const owner = useRequestOwner();

    return async function fetchJudicialRecordReviewView(memberId: string): Promise<JudicialRecordReviewView> {
        const response = await context.value.authenticatedServer.request({
            method: 'GET',
            path: `/members/${encodeURIComponent(memberId)}/judicial-record/review`,
            decoder: JudicialRecordReviewView as Decoder<JudicialRecordReviewView>,
            shouldRetry: false,
            owner,
        });

        return response.data;
    };
}

/**
 * Submits the review. Answers with the member, because the status the rest of the application reads is
 * derived from the record together with the member's responsibilities and age - the client is told it rather
 * than working out what the outcome implies.
 */
export function useSubmitJudicialRecordReview() {
    const context = useContext();
    const owner = useRequestOwner();

    return async function submitJudicialRecordReview(memberId: string, reviewDecision: JudicialRecordReviewAction, comment: string | null, recordId: string | null): Promise<MembersBlob> {
        const response = await context.value.authenticatedServer.request({
            method: 'POST',
            path: `/members/${encodeURIComponent(memberId)}/judicial-record/review`,
            body: { reviewDecision, comment, recordId },
            decoder: MembersBlobStruct as Decoder<MembersBlob>,
            shouldRetry: false,
            owner,
        });

        return response.data;
    };
}
