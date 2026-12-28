import { AppManager } from '@stamhoofd/frontend-platform/AppManager';
import { Organization } from '@stamhoofd/structures';
import { TestUtils } from '@stamhoofd/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { getOrganizationDashboardUrl } from './getOrganizationDashboardUrl';

afterEach(() => {
    vi.restoreAllMocks();
});

const organization = Organization.create({ uri: 'de-zwaluwen' });

test('is relative on the dashboard domain, so it also works in the native app', () => {
    vi.spyOn(AppManager.shared, 'isOnDashboardDomain', 'get').mockReturnValue(true);
    expect(getOrganizationDashboardUrl(organization)).toBe('/beheerders/de-zwaluwen');
});

test('leaves the domain of another organization', () => {
    vi.spyOn(AppManager.shared, 'isOnDashboardDomain', 'get').mockReturnValue(false);
    expect(getOrganizationDashboardUrl(organization)).toBe(`https://${STAMHOOFD.domains.dashboard}/beheerders/de-zwaluwen`);
});

test('has no organization in single organization mode', () => {
    TestUtils.setEnvironment('singleOrganization', organization.id);
    expect(getOrganizationDashboardUrl(organization)).toBe('/beheerders');
});
