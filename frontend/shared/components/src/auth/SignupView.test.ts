import { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import { Platform } from '@stamhoofd/structures';
import { shallowMount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import SignupView from './SignupView.vue';

test('Each password field has a placeholder that matches its title', () => {
    const wrapper = shallowMount(SignupView, {
        global: {
            renderStubDefaultSlot: true,
            mocks: { $t, STAMHOOFD: (globalThis as any).STAMHOOFD },
            provide: {
                $context: new SessionContext(null, Platform.create({})),
            },
        },
    });

    expect(wrapper.find('#new-password').attributes('placeholder')).toBe($t('%WV'));
    expect(wrapper.find('#confirm-password').attributes('placeholder')).toBe($t('%WW'));
    wrapper.unmount();
});
