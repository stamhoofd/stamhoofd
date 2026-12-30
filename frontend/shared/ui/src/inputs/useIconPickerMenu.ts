import { ComponentWithProperties, NavigationController } from '@stamhoofd/browser-navigation';
import { ref } from 'vue';
import { usePositionableSheet } from '../overlays/usePositionableSheet.ts';
import type { IconOption, PickedIcon, SvgIconOption } from './PickedIcon.ts';
import STIconPickerMenu from './STIconPickerMenu.vue';

export type IconPickerMenuOptions = {
    label: string;
    getIcon: () => PickedIcon | null;
    getColor: () => string | null;
    optional?: boolean;
    placeholder?: PickedIcon | null;
    placeholderColor?: string | null;
    suggestions?: IconOption[];
    loadMoreIcons?: () => Promise<SvgIconOption[]>;
    /** Null goes back to no icon. */
    chooseHandler: (icon: PickedIcon | null) => void;
    colorHandler: (color: string | null) => void;
    uploadHandler: (file: File) => void;
};

/** Opens the menu of an STIconPicker from another button, such as a tool that adds an icon. See the props of STIconPicker. */
export function useIconPickerMenu() {
    const { presentPositionableSheet } = usePositionableSheet();
    const open = ref(false);

    async function show(event: MouseEvent, options: IconPickerMenuOptions) {
        // Not loaded asynchronously: the menu is small and opens without waiting
        // eslint-disable-next-line stamhoofd/async-component-with-properties
        const root = new ComponentWithProperties(STIconPickerMenu, { optional: false, placeholder: null, placeholderColor: null, suggestions: [], ...options });
        const menu = new ComponentWithProperties(NavigationController, {
            root,
            onVnodeBeforeMount: () => {
                open.value = true;
            },
            onVnodeUnmounted: () => {
                open.value = false;
            },
        });
        await presentPositionableSheet(event, { components: [menu] }, { width: 360, padding: 6, align: 'start', minimumHeight: 380 });
    }

    return { open, show };
}
