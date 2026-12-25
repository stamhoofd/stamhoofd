import { computed } from 'vue';
import { useUser } from './useUser.ts';

/** Staff of Stamhoofd, for settings that customers can't change. The API checks this too. */
export function useIsStamhoofd() {
    const user = useUser();

    return computed(() => {
        const email = user.value?.email ?? '';
        return email.endsWith('@stamhoofd.be') || email.endsWith('@stamhoofd.nl');
    });
}
