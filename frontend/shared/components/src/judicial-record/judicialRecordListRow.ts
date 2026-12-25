import type { ListRow, ListRowPill } from '#tables/classes/ListRow';
import type { PlatformMember } from '@stamhoofd/structures';
import { JudicialRecordHelper, JudicialRecordReviewDecision } from '@stamhoofd/structures';

const defaults = ['reviewDecision', 'createdAt', 'reviewedBy'];

const decisionIcons: Record<JudicialRecordReviewDecision, Omit<ListRowPill, 'label'>> = {
    [JudicialRecordReviewDecision.UnderReview]: { icon: 'clock', variant: 'warning' },
    [JudicialRecordReviewDecision.Ok]: { icon: 'success', variant: 'success' },
    [JudicialRecordReviewDecision.TemporarilyRejected]: { icon: 'undo', variant: 'secondary' },
    [JudicialRecordReviewDecision.PermanentlyRejected]: { icon: 'canceled', variant: 'error' },
};

export const judicialRecordListRow: ListRow<PlatformMember> = {
    getTitle: ({ patchedMember }) => patchedMember.details.name.trim() || $t('%1PM'),
    isDefaultField: column => defaults.includes(column.id),
    getContent({ patchedMember: { judicialRecord } }, fields) {
        const deliveredAt = fields.text('createdAt');
        const reviewer = fields.text('reviewedBy');
        const decision = fields.has('reviewDecision') ? judicialRecord?.reviewDecision : undefined;
        return {
            facts: [
                deliveredAt ? $t('Ingediend {date}', { date: deliveredAt }) : '',
                reviewer && (judicialRecord?.reviewDetails?.name ? $t('Nagekeken door {name}', { name: reviewer }) : $t('{name} nagekeken', { name: reviewer })),
            ],
            // Also when it is approved: that is what someone looks for here
            pills: [decision ? { label: JudicialRecordHelper.getReviewDecisionName(decision), ...decisionIcons[decision] } : undefined],
        };
    },
};
