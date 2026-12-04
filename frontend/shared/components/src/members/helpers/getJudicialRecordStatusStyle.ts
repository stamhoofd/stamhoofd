import { JudicialRecordStatus } from '@stamhoofd/structures';

/**
 * The color of a judicial record status in a table column: green for an accepted extract, red for a missing or
 * refused one, purple for one refused for now, yellow while a reviewer still has to look at it and grey when
 * none is asked for.
 */
export function getJudicialRecordStatusStyle(status: JudicialRecordStatus): string {
    switch (status) {
        case JudicialRecordStatus.Ok:
            return 'success';
        case JudicialRecordStatus.UnderReview:
            return 'warn';
        case JudicialRecordStatus.TemporarilyRejected:
            return 'secundary';
        case JudicialRecordStatus.Required:
        case JudicialRecordStatus.PermanentlyRejected:
            return 'error';
        case JudicialRecordStatus.NotRequired:
            return 'tag-gray';
    }
}
