import { JudicialRecordCheck, JudicialRecordCheckStatus } from '@stamhoofd/structures';
import type { ThumbnailBadge } from '@stamhoofd/ui/typography/ThumbnailBadge.ts';

export function useJudicialRecordCheckTranslations(): {
    getTitle: (check: JudicialRecordCheck) => string;
    getIcon: (check: JudicialRecordCheck) => string;
} {
    const titles: Record<JudicialRecordCheck, string> = {
        [JudicialRecordCheck.Authentic]: $t('%aBw'),
        [JudicialRecordCheck.Model]: $t('%aDk'),
        [JudicialRecordCheck.Identity]: $t('%aBz'),
        [JudicialRecordCheck.Age]: $t('%aEE'),
        [JudicialRecordCheck.EmptyRecord]: $t('%aCD'),
    };

    const icons: Record<JudicialRecordCheck, string> = {
        [JudicialRecordCheck.Authentic]: 'privacy',
        [JudicialRecordCheck.Model]: 'file',
        [JudicialRecordCheck.Identity]: 'user',
        [JudicialRecordCheck.Age]: 'clock',
        [JudicialRecordCheck.EmptyRecord]: 'check-list',
    };

    return {
        getTitle: (check: JudicialRecordCheck) => titles[check],
        getIcon: (check: JudicialRecordCheck) => icons[check],
    };
}

/** The colour of the tile behind a check's icon. */
export function getJudicialRecordCheckVariant(status: JudicialRecordCheckStatus): 'success' | 'error' | 'gray' {
    switch (status) {
        case JudicialRecordCheckStatus.Passed: return 'success';
        case JudicialRecordCheckStatus.Failed: return 'error';

        // No verdict is not a verdict: grey, with the reason saying what it is waiting on.
        case JudicialRecordCheckStatus.Pending: return 'gray';
    }
}

/** The small badge in the corner of the tile. */
export function getJudicialRecordCheckBadge(status: JudicialRecordCheckStatus): ThumbnailBadge {
    switch (status) {
        case JudicialRecordCheckStatus.Passed: return { icon: 'success', variant: 'success' };
        case JudicialRecordCheckStatus.Failed: return { icon: 'canceled', variant: 'error' };
        case JudicialRecordCheckStatus.Pending: return { icon: 'dot', variant: 'gray' };
    }
}
