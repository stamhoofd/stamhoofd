import { useCurrentComponent } from '@stamhoofd/browser-navigation';
import type { Ref } from 'vue';
import { inject, provide, ref } from 'vue';

const key = 'inputs_translatable';

/**
 * Set to false when readers can't choose their language: the texts can't be translated then in this view, nor in the
 * views that are opened from it. Existing translations can still be changed.
 */
export function useProvideTranslatable(translatable: Readonly<Ref<boolean>>) {
    provide(key, translatable);

    const component = useCurrentComponent();
    if (component) {
        component.provide[key] = translatable;
    }
}

export function useTranslatable(): Readonly<Ref<boolean>> {
    // Not the default of inject(), because a view of the navigation says that every key is provided
    return inject<Readonly<Ref<boolean>> | undefined>(key, undefined) ?? ref(true);
}
