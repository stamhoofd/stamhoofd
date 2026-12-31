import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { MemberTrustDetails, MemberTrustStatus } from '@stamhoofd/structures/attendance/MemberTrust.js';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { computed, defineComponent } from 'vue';
import { useMemberTrust } from './useMemberTrust.ts';

function init(isEnabled = true) {
    const responses: ((status: MemberTrustStatus | null) => void)[] = [];
    const request = vi.fn(() => new Promise((resolve) => {
        responses.push(status => resolve({ data: MemberTrustDetails.create({ registeredAt: new Date(), status }) }));
    }));
    let trust!: ReturnType<typeof useMemberTrust>;
    render(defineComponent({
        setup() {
            trust = useMemberTrust(computed(() => ({ id: 'amira' }) as PlatformMember), computed(() => isEnabled));
            return () => null;
        },
    }), { global: { provide: { $context: { authenticatedServer: { request } } } } });
    return { trust, responses };
}

test('no longer asks whether you know a member after you registered them', async () => {
    const { trust, responses } = init();
    responses[0](null);
    await vi.waitFor(() => expect(trust.isUnknown).toBe(true));

    await Promise.race([GlobalEventBus.sendEvent('members-added', []), new Promise(resolve => setTimeout(resolve, 50))]);
    await vi.waitFor(() => expect(responses).toHaveLength(2));
    // Stays visible while it loads
    expect(trust.isUnknown).toBe(true);
    responses[1](MemberTrustStatus.Trusted);
    await vi.waitFor(() => expect(trust.isUnknown).toBe(false));
});

test('an older response does not replace a newer one', async () => {
    const { trust, responses } = init();
    void GlobalEventBus.sendEvent('members-added', []);
    await vi.waitFor(() => expect(responses).toHaveLength(2));
    responses[1](MemberTrustStatus.Trusted);
    await vi.waitFor(() => expect(trust.details?.status).toBe(MemberTrustStatus.Trusted));
    responses[0](null);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(trust.isUnknown).toBe(false);
});
