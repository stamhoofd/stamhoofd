import { reportCaughtException } from '#errors/reportCaughtException';
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { useDismiss, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import type { MemberWithRegistrationsBlob, PlatformMember } from '@stamhoofd/structures';

import { GlobalEventBus } from '@stamhoofd/frontend-application/EventBus';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { useChooseGroupForMember } from '#members/checkout/useCheckoutRegisterItem.ts';
import { useEditMember } from '#members/hooks/useEditMember.ts';
import { useMemberNickname } from '#members/hooks/useMemberNickname.ts';
import { usePlatformFamilyManager } from '#members/PlatformFamilyManager';
import type { SecondaryViewAction } from '#navigation/viewActions.ts';
import { computed } from 'vue';

/** What a parent can do with a member in the member portal. */
export function useMemberViewActions(member: PlatformMember, options: { getPictureAction: () => SecondaryViewAction | null }) {
    const $editMember = useEditMember();
    const present = usePresent();
    const dismiss = useDismiss();
    const platformFamilyManager = usePlatformFamilyManager();
    const chooseGroupForMember = useChooseGroupForMember();
    const { hasNickname, editText: nicknameText, edit: editNickname } = useMemberNickname(() => member);

    async function editMember() {
        await $editMember(member, { title: $t('%XO') });
    }
    async function addRegistration() {
        await chooseGroupForMember({ member: member, displayOptions: { action: 'show' } });
    }

    async function deleteMember() {
        const name = member.patchedMember.name;

        await present({
            components: [
                AsyncComponent(() => import('#views/DeleteView.vue'), {
                    title: $t('%15Y', { name }),
                    description: $t('%15Z', { name }),
                    confirmationTitle: $t('%eu'),
                    confirmationPlaceholder: $t('%10H'),
                    confirmationCode: name,
                    checkboxText: $t('%6P'),
                    onDelete: async () => {
                        const patch = new PatchableArray() as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
                        patch.addDelete(member.id);

                        await platformFamilyManager.isolatedPatch([member], patch);
                        GlobalEventBus.sendEvent('members-deleted', [member]).catch(reportCaughtException('browser.application.event_listener'));

                        Toast.success(
                            $t('%15D', {
                                name,
                            }),
                        ).show();

                        await dismiss({ force: true });
                        return true;
                    },
                }),
            ],
            modalDisplayStyle: 'sheet',
        });
    }

    return computed<SecondaryViewAction[]>(() => {
        const pictureAction = options.getPictureAction();
        return [
            { name: $t('%fk', { member: member.patchedMember.firstName }), placement: 'main', action: addRegistration },
            { name: $t('%XO'), placement: 'icon', icon: 'edit', testId: 'edit-member-button', action: editMember },
            { name: nicknameText.value, icon: 'label', enabled: hasNickname.value, action: editNickname },
            ...(pictureAction ? [pictureAction] : []),
            { name: $t('%ek'), icon: 'trash', destructive: true, enabled: member.patchedMember.registrations.length === 0, action: deleteMember },
        ];
    });
}
