import { JudicialRecordCheck, JudicialRecordCheckReport, JudicialRecordCheckResult, JudicialRecordCheckStatus, judicialRecordChecksInOrder } from '@stamhoofd/structures';
import { expect, test } from 'vitest';
import { render } from 'vitest-browser-vue';

import JudicialRecordCheckList from './JudicialRecordCheckList.vue';

const allPassed = JudicialRecordCheckReport.create({
    checks: judicialRecordChecksInOrder.map(check => JudicialRecordCheckResult.create({
        check,
        status: JudicialRecordCheckStatus.Passed,
        reason: 'Daarom.',
    })),
});

function renderList(props: { report: JudicialRecordCheckReport | null }) {
    return render(JudicialRecordCheckList, { props, global: { mocks: { $t } } });
}

test('shows every check to the member, the empty record one included', async () => {
    const screen = renderList({ report: allPassed });

    await expect.element(screen.getByText('Blanco strafregister', { exact: true })).toBeVisible();
    expect(screen.getByTestId('judicial-record-check').elements()).toHaveLength(judicialRecordChecksInOrder.length);
});

function refuse(...refused: { check: JudicialRecordCheck; reason: string }[]) {
    return JudicialRecordCheckReport.create({
        checks: judicialRecordChecksInOrder.map((check) => {
            const failed = refused.find(r => r.check === check);
            return JudicialRecordCheckResult.create({
                check,
                status: failed ? JudicialRecordCheckStatus.Failed : JudicialRecordCheckStatus.Pending,
                reason: failed?.reason ?? 'We lazen dit document niet.',
            });
        }),
    });
}

test('says above the list what is wrong with the document, and nothing about the checks that could not run', async () => {
    const screen = renderList({ report: refuse(
        { check: JudicialRecordCheck.Authentic, reason: 'De ondertekening klopt niet.' },
        { check: JudicialRecordCheck.Model, reason: 'De ondertekening klopt niet.' },
    ) });

    await expect.element(screen.getByRole('alert')).toHaveTextContent('De ondertekening klopt niet.');
    expect(screen.getByRole('alert').elements()).toHaveLength(1);
    expect(screen.container.textContent).not.toContain('We lazen dit document niet.');
    expect(screen.getByRole('img', { name: 'Niet in orde' }).elements()).toHaveLength(2);
    expect(screen.getByRole('img', { name: 'Niet gecontroleerd' }).elements()).toHaveLength(3);
});

test('does not call a record that is not blank a problem with the document', async () => {
    const screen = renderList({ report: refuse({ check: JudicialRecordCheck.EmptyRecord, reason: 'Er staan veroordelingen op.' }) });

    await expect.element(screen.getByRole('img', { name: 'Niet in orde' })).toBeVisible();
    expect(screen.getByRole('alert').elements()).toHaveLength(0);
});

test('gives no verdict while the checks still run', async () => {
    const screen = renderList({ report: null });

    await expect.element(screen.getByText('Blanco strafregister', { exact: true })).toBeVisible();
    expect(screen.getByRole('img', { name: /orde|gecontroleerd/ }).elements()).toHaveLength(0);
});

test('says once why checks could not run when nothing else is wrong', async () => {
    const screen = renderList({ report: refuse() });

    const reason = screen.getByTestId('judicial-record-check-not-run');
    await expect.element(reason).toHaveTextContent('We lazen dit document niet.');
    expect(reason.elements()).toHaveLength(1);
    expect(screen.getByRole('alert').elements()).toHaveLength(0);
});
