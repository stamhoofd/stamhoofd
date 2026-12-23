import { useDeviceWidth } from '@stamhoofd/components/hooks/useDeviceWidth';
import { computed } from 'vue';

/** Same width as the phone layout of STListItem. */
export function useIsPhoneWidth() {
    const width = useDeviceWidth();
    return computed(() => width.value <= 450);
}
