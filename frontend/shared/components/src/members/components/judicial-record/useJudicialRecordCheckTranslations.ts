import { JudicialRecordCheck } from '@stamhoofd/structures';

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
