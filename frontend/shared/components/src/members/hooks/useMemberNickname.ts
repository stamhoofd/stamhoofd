import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { usePresent } from '@stamhoofd/browser-navigation';
import type { PlatformMember } from '@stamhoofd/structures';
import { computed } from 'vue';
import { useHasAttendance } from './useHasAttendance.ts';

/** The nickname in the view of a member, which shows it instead of the name. */
export function useMemberNickname(getMember: () => PlatformMember) {
    const present = usePresent();
    const hasNickname = useHasAttendance(getMember);
    /** Null without a nickname, and where nicknames are not used */
    const nickname = computed(() => hasNickname.value ? getMember().patchedMember.details.nickname : null);
    const editText = computed(() => nickname.value ? $t('Bijnaam wijzigen') : $t('Bijnaam instellen'));

    async function edit() {
        await present({
            components: [AsyncComponent(() => import('../EditNicknameView.vue'), { member: getMember() })],
            modalDisplayStyle: 'sheet',
        });
    }

    return { hasNickname, nickname, editText, edit };
}
