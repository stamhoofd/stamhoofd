import { JudicialRecordStatus, MemberDetails, MemberWithRegistrationsBlob, Organization, Platform, PlatformFamily, PlatformMember } from '@stamhoofd/structures';
import { expect, test, vi } from 'vitest';
import { render } from 'vitest-browser-vue';
import { reactive } from 'vue';
import JudicialRecordSuccessView from './JudicialRecordSuccessView.vue';

function createMember() {
    const platform = Platform.create({});
    const organization = Organization.create({ name: 'KSA Sint-Jan' });
    const family = new PlatformFamily({ platform, contextOrganization: organization });

    const member = new PlatformMember({
        family,
        member: MemberWithRegistrationsBlob.create({
            organizationId: organization.id,
            details: MemberDetails.create({
                firstName: 'Simon',
                lastName: 'Backx',
            }),
        }),
    });
    family.add(member);

    return reactive(member) as unknown as PlatformMember;
}

function renderView({ status, onBehalfOfMember = false }: { status: JudicialRecordStatus; onBehalfOfMember?: boolean }) {
    const dismiss = vi.fn().mockResolvedValue(undefined);

    render(JudicialRecordSuccessView, {
        props: {
            member: createMember(),
            onBehalfOfMember,
            status,
        },
        global: {
            provide: {
                reactive_navigation_pop: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_dismiss: dismiss,
                reactive_navigation_present: vi.fn().mockResolvedValue(undefined),
                reactive_navigation_push: vi.fn().mockResolvedValue(undefined),
            },
            config: {
                globalProperties: {
                    $t: (globalThis as any).$t,
                    STAMHOOFD: (globalThis as any).STAMHOOFD,
                    $isMobile: false,
                    $isPhone: false,
                } as any,
            },
        },
    });

    return { dismiss };
}

function title() {
    return document.querySelector<HTMLElement>('[data-testid="judicial-record-success-title"]')!;
}

test('Says an approved extract was checked and approved', () => {
    renderView({ status: JudicialRecordStatus.Ok });

    expect(title().textContent).toContain('Jouw uittreksel is nagekeken en goedgekeurd');
});

test('Says an extract a reviewer still looks at was stored', () => {
    renderView({ status: JudicialRecordStatus.UnderReview });

    expect(title().textContent).toContain('Jouw uittreksel is opgeslagen en wordt beoordeeld');
});

test('Tells an administrator whose extract it is about', () => {
    renderView({ status: JudicialRecordStatus.UnderReview, onBehalfOfMember: true });

    expect(title().textContent).toContain('Het uittreksel van Simon is opgeslagen en wordt beoordeeld');
});

test('Closes on its button', async () => {
    const { dismiss } = renderView({ status: JudicialRecordStatus.Ok });

    document.querySelector<HTMLButtonElement>('[data-testid="judicial-record-close"]')!.click();

    await vi.waitFor(() => {
        expect(dismiss).toHaveBeenCalledTimes(1);
    });
});

test.each([
    [JudicialRecordStatus.UnderReview, false, true],
    [JudicialRecordStatus.UnderReview, true, false],
    [JudicialRecordStatus.Ok, false, false],
])('with status %s, on behalf of the member %s, says what happens next: %s', (status, onBehalfOfMember, expected) => {
    renderView({ status, onBehalfOfMember });

    expect(document.querySelector('[data-testid="judicial-record-success-next"]') !== null).toBe(expected);
});
