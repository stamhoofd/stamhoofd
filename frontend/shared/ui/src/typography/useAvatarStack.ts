import type { InjectionKey, Ref } from 'vue';
import { inject, provide } from 'vue';

export type AvatarSize = 'small' | 'medium';

type AvatarStackContext = {
    size: Readonly<Ref<AvatarSize | undefined>>;
};

const key: InjectionKey<AvatarStackContext> = Symbol('STAvatarStack');

export function provideAvatarStack(context: AvatarStackContext) {
    provide(key, context);
}

/** The surrounding STAvatarStack, or null outside a stack. */
export function useAvatarStack(): AvatarStackContext | null {
    return inject(key, null);
}
