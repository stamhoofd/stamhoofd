import { ComponentWithProperties, useShow } from '@stamhoofd/browser-navigation';
import type { Ref } from 'vue';
import { computed, getCurrentInstance } from 'vue';
import { useArrowUpDown } from './useArrowUpDown';
import { useIsMobile } from './useIsMobile';

export function useBackForward<T extends { id: string }, Name extends string, Props>(name: Name, props: Props & {
    getPrevious: ((current: T) => T | null) | null;
    getNext: ((current: T) => T | null) | null;
} & Record<Name, T>, otherProps?: Ref<Partial<Props>>) {
    useArrowUpDown({
        up: goBack,
        down: goForward,
    });
    const show = useShow();
    // The buttons take too much room in the navigation bar of a phone
    const isMobile = useIsMobile();

    const hasPrevious = computed(() => {
        if (isMobile || !props.getPrevious) {
            return false;
        }
        return !!props.getPrevious(props[name]);
    });

    const hasNext = computed(() => {
        if (isMobile || !props.getNext) {
            return false;
        }
        return !!props.getNext(props[name]);
    });

    const instance = getCurrentInstance();
    async function seek(previous = true) {
        const object = previous ? props.getPrevious?.(props[name]) : props.getNext?.(props[name]);

        if (!object) {
            return;
        }
        const component = new ComponentWithProperties(instance!.type, {
            ...props,
            ...otherProps?.value,
            [name]: object,
        });

        await show({
            components: [component],
            replace: 1,
            adjustHistory: false,
            reverse: previous,
            animated: false,
            url: object.id,
        });
    }

    async function goBack() {
        await seek(true);
    }

    async function goForward() {
        await seek(false);
    }

    return {
        hasNext,
        hasPrevious,
        goBack,
        goForward,
    };
}
