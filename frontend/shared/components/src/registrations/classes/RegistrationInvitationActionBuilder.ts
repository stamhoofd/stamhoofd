import { reportBrowserException, reportCaughtException } from '#errors/reportCaughtException';
import { useContext } from '#hooks/useContext.ts';
import type { TableAction } from '#tables/classes/TableAction.ts';
import { InMemoryTableAction } from '#tables/classes/TableAction.ts';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import type { SessionContext } from '@stamhoofd/frontend-session/SessionContext';
import type { Group, OrganizationRegistrationPeriod, RegistrationInvitation, RegistrationInvitationRequest } from '@stamhoofd/structures';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import type { RegistrationInvitationEvenOrigin } from './useRegistrationInvitationEventListener';
import { RegistrationInvitationEventBus } from './useRegistrationInvitationEventListener';

export function useRegistrationInvitationActionBuilder() {
    const context = useContext();
    const owner = useRequestOwner();

    return (options: { group: Group; eventOrigin: RegistrationInvitationEvenOrigin; organizationPeriod?: OrganizationRegistrationPeriod | null }) => {
        return new RegistrationInvitationActionBuilder({
            ...options,
            context: context.value,
            owner,
        });
    };
}

export class RegistrationInvitationActionBuilder {
    private readonly group: Group;
    private readonly context: SessionContext;
    private readonly owner: any;
    private readonly eventOrigin: RegistrationInvitationEvenOrigin;
    private readonly organizationPeriod: OrganizationRegistrationPeriod | null;

    get hasWrite() {
        return this.context.auth.canAccessGroup(this.group, PermissionLevel.Write, undefined, this.organizationPeriod);
    }

    constructor(settings: {
        group: Group;
        context: SessionContext;
        owner: any;
        eventOrigin: RegistrationInvitationEvenOrigin;
        organizationPeriod?: OrganizationRegistrationPeriod | null;
    }) {
        this.group = settings.group;
        this.organizationPeriod = settings.organizationPeriod ?? null;
        this.context = settings.context;
        this.owner = settings.owner;
        this.eventOrigin = settings.eventOrigin;
    }

    getActions() {
        const actions: TableAction<RegistrationInvitation>[] = [];

        const deleteAction = this.getDeleteAction();
        if (deleteAction) {
            actions.push(deleteAction);
        }

        return actions;
    }

    private getDeleteAction(): TableAction<RegistrationInvitation> | null {
        if (!this.hasWrite) {
            return null;
        }

        return getDeleteInvitationAction({
            organizationId: this.group.organizationId,
            context: this.context,
            owner: this.owner,
            eventOrigin: this.eventOrigin,
        });
    }
}

export function getDeleteInvitationAction({ organizationId, context, owner, eventOrigin, afterDelete }: { organizationId: string; context: SessionContext; owner: any; eventOrigin: RegistrationInvitationEvenOrigin | undefined; afterDelete?: () => void }): TableAction<RegistrationInvitation> | null {
    return new InMemoryTableAction({
        name: $t('%Kk'),
        destructive: true,
        priority: 1,
        groupIndex: 100,
        needsSelection: true,
        allowAutoSelectAll: false,
        icon: 'trash',
        handler: async (invitations: RegistrationInvitation[]) => {
            const message = invitations.length === 1
                ? $t('%1Tv', { name: invitations[0].member.name })
                : $t('%Zg7', { count: invitations.length });
            const isConfirm = await CenteredMessage.confirm({
                title: message,
                confirmText: $t('%Kk'),
                destructive: true,
                availabilityDelay: 2_000,
            });

            if (isConfirm) {
                deleteInvitations({
                    invitations,
                    organizationId,
                    context,
                    owner,
                    eventOrigin,
                    afterDelete,
                })
                    .catch(reportCaughtException('browser.components.registration_invitation_action_builder'));
            }
        },
    });
}

async function deleteInvitations({ invitations, organizationId, context, owner, eventOrigin, afterDelete }: { invitations: RegistrationInvitation[]; organizationId: string; context: SessionContext; owner: any; eventOrigin: RegistrationInvitationEvenOrigin | undefined; afterDelete?: () => void }) {
    const patchableArray: PatchableArrayAutoEncoder<RegistrationInvitationRequest> = new PatchableArray();
    invitations.forEach(i => patchableArray.addDelete(i.id));

    try {
        await context.getAuthenticatedServerForOrganization(organizationId).request({
            method: 'PATCH',
            path: '/registration-invitations',
            body: patchableArray,
            owner,
        });

        RegistrationInvitationEventBus.sendEvent('updated', { groupIds: new Set(invitations.map(i => i.group.id)), origin: eventOrigin, deleted: invitations }).catch(reportCaughtException('browser.application.event_listener'));

        if (afterDelete) {
            afterDelete();
        }
    } catch (e) {
        reportBrowserException('browser.components.registration_invitation_action_builder', e);
        console.error(e);
        Toast.fromError(e).show();
        return;
    }

    const successMessage = invitations.length === 1 ? $t('%1Tu') : $t('%1U8', { count: invitations.length });
    new Toast(successMessage, 'success green').show();
}
