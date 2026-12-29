import { ComponentWithProperties } from '@stamhoofd/browser-navigation';
import { setExceptionReporter } from '@stamhoofd/common-errors';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { ref } from 'vue';
import { renderInModalStack } from '../../tests/helpers/openFilterSheet';
import InternalAdminsBox from './InternalAdminsBox.vue';

const member = { id: 'member', name: 'Lotte Peeters', users: [], getResponsibilities: () => [] };

vi.mock('./hooks/useAdmins', () => ({
    useAdmins: () => ({ memberHasFullAccess: () => false, memberHasNoRoles: () => false, sortedMembers: ref([member]) }),
}));
vi.mock('#fetchers/useMembersObjectFetcher.ts', () => ({
    useMembersObjectFetcher: () => ({ fetch: async () => ({ results: [] }) }),
}));
vi.mock('#hooks/useOrganization.ts', () => ({ useOrganization: () => ref(null) }));
vi.mock('#hooks/usePlatform.ts', () => ({ usePlatform: () => ref({}) }));
vi.mock('#hooks/useUser.ts', () => ({ useUser: () => ref(null) }));

afterEach(() => {
    setExceptionReporter(undefined);
    vi.restoreAllMocks();
});

test('tells that the member of an administrator no longer exists', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reporter = vi.fn();
    setExceptionReporter(reporter);

    // A test renders the view right away, without loading it asynchronously
    // eslint-disable-next-line stamhoofd/async-component-with-properties
    await renderInModalStack(new ComponentWithProperties(InternalAdminsBox));
    await page.getByText('Lotte Peeters').click();

    await vi.waitFor(() => expect(document.querySelector('.error-box')).not.toBeNull());
    expect(document.querySelector('.error-box')!.textContent).toContain('Lid niet (meer) gevonden');
    expect(reporter).not.toHaveBeenCalled();
});
