import type { Component, InjectionKey } from 'vue';
import { inject, provide } from 'vue';

export type OrganizationViewLoaders = {
    /** The view of an organization in the administration portal. */
    organization: () => Promise<Component>;
};

export const organizationViewLoadersKey: InjectionKey<OrganizationViewLoaders> = Symbol('organizationViewLoaders');

export function useProvideOrganizationViewLoaders(value: OrganizationViewLoaders) {
    provide(organizationViewLoadersKey, value);
}

export function useOrganizationViewLoaders(): OrganizationViewLoaders {
    const loaders = inject(organizationViewLoadersKey, null);
    if (!loaders) {
        throw new Error('Organization view loaders have not been provided');
    }
    return loaders;
}
