import { reportCaughtException } from '#errors/reportCaughtException';
import type { Decoder } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useRequestOwner } from '#hooks/networking/useRequestOwner';
import { Organization } from '@stamhoofd/structures';
import type { Ref } from 'vue';
import { computed, ref, unref, watchEffect } from 'vue';
import { ErrorBox } from '../../errors/ErrorBox';
import { useContext } from '#hooks/useContext.ts';
import { useOrganization } from '#hooks/useOrganization.ts';

import type { NavigationActions } from '../../types/NavigationActions';

export function useLoadOrganization() {
    const context = useContext();
    const owner = useRequestOwner();

    async function loadOrganization(id: string) {
        const response = await context.value.getOptionalAuthenticatedServerForOrganization(id).request({
            method: 'GET',
            path: '/organization',
            decoder: Organization as Decoder<Organization>,
            shouldRetry: true,
            owner,
        });

        return response.data;
    }

    return loadOrganization;
}

export function useExternalOrganization(organizationId: Ref<string | null>, organizationHint?: Organization | null | Ref<Organization | null>) {
    const organization = useOrganization();
    const loadedOrganization = ref(null) as Ref<Organization | null>;
    const errorBox = ref(null) as Ref<ErrorBox | null>;
    const present = usePresent();
    const context = useContext();

    let loadingOrganizationId: string | null; // not reactive
    let loadingCount = 0;

    const owner = useRequestOwner();

    const externalOrganization = computed(() => {
        if (!organizationId.value) {
            return null;
        }

        if (organizationId.value === organization.value?.id) {
            return organization.value;
        }
        const unreffed = unref(organizationHint);

        if (unreffed && unreffed.id === organizationId.value) {
            return unreffed;
        }

        return loadedOrganization.value;
    });

    function check() {
        if (organizationId.value && (!externalOrganization.value || externalOrganization.value.id !== organizationId.value)) {
            // Start loading
            loadOrganization().catch(reportCaughtException('browser.components.use_external_organization'));
        }
    }

    watchEffect(() => {
        check();
    });

    async function loadOrganization() {
        const id = organizationId.value;
        if (loadingOrganizationId === id) {
            // Already loading
            return;
        }

        loadingOrganizationId = id;
        loadingCount++;
        const currentCount = loadingCount;

        try {
            errorBox.value = null;
            const response = await context.value.getOptionalAuthenticatedServerForOrganization(organizationId.value).request({
                method: 'GET',
                path: '/organization',
                decoder: Organization as Decoder<Organization>,
                shouldRetry: true,
                owner,
            });

            if (loadingCount !== currentCount) {
                // Ignore
                return;
            }

            loadingOrganizationId = null;

            if (response.data.id === organizationId.value) {
                loadedOrganization.value = response.data;
            }
        } catch (e) {
            if (loadingCount !== currentCount) {
                // Ignore
                return;
            }

            loadingOrganizationId = null;
            errorBox.value = new ErrorBox(e);
        }
    }

    return {
        loading: computed(() => externalOrganization.value === null && !!organizationId.value),
        errorBox,
        externalOrganization,
        choose: async function chooseOrganizer(title: string, canSelect?: (organization: Organization) => (Promise<boolean> | boolean)) {
            await present({
                components: [
                    new ComponentWithProperties(NavigationController, {
                        root: AsyncComponent(() => import('#members/SearchOrganizationView.vue'), {
                            title,
                            selectOrganization: async (organization: Organization, { dismiss }: NavigationActions) => {
                                if (canSelect && !(await canSelect(organization))) {
                                    return;
                                }
                                await dismiss({ force: true });
                                loadedOrganization.value = organization;
                                organizationId.value = organization.id;
                            },
                        }),
                    }),
                ],
                modalDisplayStyle: 'popup',
            });
        },
    };
}
