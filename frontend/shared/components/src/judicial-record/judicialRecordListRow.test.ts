import { Column } from '#tables/classes/Column';
import { ListRowFields } from '#tables/classes/ListRow';
import { JudicialRecordHelper, JudicialRecordReviewDecision, MemberDetails, MemberJudicialRecord, MemberWithRegistrationsBlob, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { judicialRecordListRow } from './judicialRecordListRow';

function getPills(reviewDecision: JudicialRecordReviewDecision | null, visible = ['reviewDecision']) {
    const member = new PlatformMember({
        family: new PlatformFamily({ platform: Platform.create({}) }),
        member: MemberWithRegistrationsBlob.create({
            details: MemberDetails.create({ firstName: 'Bram' }),
            judicialRecord: reviewDecision && MemberJudicialRecord.create({ reviewDecision }),
        }),
    });
    const columns = visible.map(id => new Column<PlatformMember, string>({ id, name: id, getValue: () => id }));
    return judicialRecordListRow.getContent(member, new ListRowFields(member, columns)).pills?.filter(pill => !!pill).map(pill => pill.label);
}

test.each(Object.values(JudicialRecordReviewDecision))('always shows the decision, also when it is the normal one: %s', (decision) => {
    expect(getPills(decision)).toEqual([JudicialRecordHelper.getReviewDecisionName(decision)]);
    expect(getPills(decision, [])).toEqual([]);
});

test('shows no decision for a member without an extract', () => {
    expect(getPills(null)).toEqual([]);
});
