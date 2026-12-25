import { Column } from '#tables/classes/Column';
import { ListRowFields } from '#tables/classes/ListRow';
import { Organization, OrganizationMetaData, OrganizationPackages, SetupStep, SetupStepReview, SetupStepType, STPackageStatus, STPackageType } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { expect, test } from 'vitest';
import { organizationListRow } from './organizationListRow';

const uri = new Column<Organization, string>({ id: 'uriPadded', name: '#', getValue: organization => organization.uri });
const [activePackages, status, setupSteps] = ['activePackages', 'status', 'setupSteps'].map(id => new Column<Organization, string>({ id, name: id, getValue: () => id }));

function getContent(organization: Organization, ...columns: Column<Organization, string>[]) {
    const { facts, ...content } = organizationListRow.getContent(organization, new ListRowFields(organization, columns));
    return { ...content, facts: facts?.filter(Boolean) };
}

test('shows the packages after the name, members first', () => {
    TestUtils.setEnvironment('userMode', 'organization');
    const packages = new Map([STPackageType.Webshops, STPackageType.TrialMembers].map(type => [type, STPackageStatus.create({ startDate: new Date(0) })]));
    const organization = Organization.create({ name: 'Chiro', uri: 'chiro', meta: OrganizationMetaData.create({ packages: OrganizationPackages.create({ packages }) }) });
    expect(getContent(organization, activePackages, uri)).toMatchObject({
        suffix: '',
        titleIcons: [{ icon: 'group' }, { icon: 'basket' }],
        facts: ['chiro'],
    });
    expect(getContent(organization).titleIcons).toEqual([]);
    expect(organizationListRow.isDefaultField(uri)).toBe(false);
});

test('shows the number after the name on a platform, by default', () => {
    TestUtils.setEnvironment('userMode', 'platform');
    expect(getContent(Organization.create({ name: 'Chiro', uri: '1234' }), uri)).toMatchObject({ suffix: '1234', titleIcons: [], facts: [] });
    expect(organizationListRow.isDefaultField(uri)).toBe(true);
});

test('only mentions an inactive organization', () => {
    expect(getContent(Organization.create({ active: true }), status).pills).toEqual([]);
    expect(getContent(Organization.create({ active: false }), status).pills).toHaveLength(1);
    expect(getContent(Organization.create({ active: false })).pills).toEqual([]);
});

test('only mentions setup steps that are not finished', () => {
    const organization = Organization.create({ name: 'Chiro' });
    const step = SetupStep.create({ totalSteps: 1 });
    organization.period.setupSteps.steps.set(SetupStepType.Companies, step);
    expect(getContent(organization, setupSteps).facts).toEqual(['0 van 1 stappen']);
    step.finishedSteps = 1;
    step.review = SetupStepReview.create({ date: new Date(), userId: 'admin', userName: 'Lotte' });
    expect(getContent(organization, setupSteps).facts).toEqual([]);
});
