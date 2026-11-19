import { JudicialRecordStatus } from '@stamhoofd/structures';

/**
 * The color of a judicial record status in a table column: green for an accepted extract, red for a missing or
 * refused one, yellow while a reviewer still has to look at it and grey when none is asked for.
 */
export function getJudicialRecordStatusStyle(status: JudicialRecordStatus): string {
    switch (status) {
        case JudicialRecordStatus.Ok:
        case JudicialRecordStatus.ConditionallyAccepted:
            return 'success';
        case JudicialRecordStatus.UnderReview:
            return 'warn';
        case JudicialRecordStatus.Required:
        case JudicialRecordStatus.TemporarilyRejected:
        case JudicialRecordStatus.PermanentlyRejected:
            return 'error';
        case JudicialRecordStatus.NotRequired:
            return 'tag-gray';
    }
}
