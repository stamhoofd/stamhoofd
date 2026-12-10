<template>
    <LoadingBoxTransition :error-box="errors.errorBox">
        <div v-if="periods" class="member-payments-view">
            <main class="container">
                <p v-if="hasFull" class="style-description-block">
                    {{ $t('%7j') }}
                </p>

                <div v-for="period of filteredPeriods" :key="period.id" class="container">
                    <hr>
                    <h2>{{ period.name }}</h2>
                    <p v-if="getMembershipsForPeriod(period.id).length === 0" class="warning-box">
                        {{ $t('%80', {werkjaar: period.name}) }}
                    </p>

                    <STList v-else>
                        <STListItem v-for="membership of getMembershipsForPeriod(period.id)" :key="membership.id" :selectable="canOpenMembership(membership)" class="right-stack" @click="openMembership(membership)">
                            <template #left>
                                <figure class="style-image-with-icon" :class="{'theme-secundary': membership.isTrial}">
                                    <figure>
                                        <span class="icon membership" />
                                    </figure>
                                    <aside v-if="membership.endDate > now">
                                        <span v-if="membership.startDate > now" class="icon small clock" />
                                        <span v-else-if="membership.expireDate && membership.expireDate < now" class="icon small warning" />
                                        <span v-else-if="membership.isTrial" class="icon trial stroke small secundary" />
                                        <span v-else class="icon small success primary" />
                                    </aside>
                                </figure>
                            </template>

                            <p v-if="membership.isTrial" class="style-title-prefix-list theme-secundary">
                                <span>{{ $t('%1IH') }}</span>
                            </p>
                            <h3 class="style-title-list">
                                <span>{{ getMembershipType(membership).name }}</span>

                                <span v-if="membership.freeAmount" class="style-tag discount inline-first">
                                    {{ $t('%g6', {days: Formatter.pluralText(membership.freeAmount, $t('%1N7'), $t('%1N6'))}) }}
                                </span>
                            </h3>
                            <p v-tooltip="$t('%g7', {date: formatDate(membership.createdAt, true)})" class="style-description-small style-tooltip">
                                {{ capitalizeFirstLetter(formatDateRange(membership.startDate, membership.expireDate ?? membership.endDate)) }}
                            </p>
                            <p v-if="membership.trialUntil && membership.trialUntil > now" class="style-description-small">
                                {{ $t('%g8', {date: formatDate(membership.trialUntil, true)}) }}
                            </p>
                            <p v-else-if="membership.trialUntil" class="style-description-small">
                                {{ $t('%16u', {date: formatDate(membership.trialUntil, true)}) }}
                            </p>

                            <p v-if="membership.organizationId === platform.membershipOrganizationId" class="style-description-small">
                                {{ $t('%Bm') }}
                            </p>
                            <template v-else>
                                <p v-if="membership.price === 0" class="style-description-small">
                                    {{ $t('%23', {organization: getOrganizationName(membership)}) }}
                                </p>
                                <p v-else-if="membership.balanceItemId" class="style-description-small">
                                    {{ $t('%Bp', {organization: getOrganizationName(membership)}) }}
                                </p>
                                <p v-else-if="membership.trialUntil && membership.trialUntil > now" class="style-description-small">
                                    {{ $t('%Bq', {organization: getOrganizationName(membership)}) }}
                                </p>
                                <p v-else-if="membership.price !== null" class="style-description-small">
                                    {{ $t('%Br', {organization: getOrganizationName(membership)}) }}
                                </p>
                                <p v-else class="style-description-small">
                                    {{ $t('%23', {organization: getOrganizationName(membership)}) }}
                                </p>
                            </template>

                            <p v-if="membership.expireDate && membership.expireDate < now && membership.endDate > now" class="style-description-small">
                                {{ $t('%g9') }}
                            </p>

                            <p v-if="membership.generated && auth.hasPlatformFullAccess()" class="style-description-small">
                                {{ $t('%81') }}
                            </p>
                            <template v-if="hasFull && (!organization || membership.organizationId === organization.id)" #right>
                                <span v-if="membership.price === null || membership.priceWithoutDiscount === null" />
                                <span v-else-if="membership.price === 0 && (membership.organizationId === platform.membershipOrganizationId || period.locked)" />
                                <span v-else-if="membership.price === membership.priceWithoutDiscount || membership.priceWithoutDiscount === 0" class="style-price-base">{{ formatPrice(membership.price) }}</span>
                                <template v-else>
                                    <span class="style-discount-old-price">{{ formatPrice(membership.priceWithoutDiscount) }}</span>
                                    <span class="style-discount-price">{{ formatPrice(membership.price) }}</span>
                                </template>

                                <LoadingButton v-if="!membership.locked && (!membership.generated || !isRegisteredAt(period.id, membership.organizationId)) && (!membership.balanceItemId || auth.hasPlatformFullAccess())" :loading="deletingMemberships.has(membership.id)">
                                    <button class="button icon trash" type="button" @click.stop="deleteMembership(membership)" />
                                </LoadingButton>

                                <button v-if="membership.locked && (auth.hasPlatformFullAccess())" v-tooltip="$t('%AJ')" class="button icon lock" type="button" @click.stop="unlockMembership(membership)" />
                            </template>
                        </STListItem>
                    </STList>

                    <p v-if="hasFull && !period.locked">
                        <button type="button" class="button text" @click="addMembership(period)">
                            <span class="icon add" />
                            <span>{{ $t('%gA', {period: period.name}) }}</span>
                        </button>
                    </p>
                </div>
            </main>
        </div>
    </LoadingBoxTransition>
</template>

<script lang="ts" setup>
import type { PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import { ComponentWithProperties, NavigationController, usePresent } from '@stamhoofd/browser-navigation';
import { AsyncComponent } from '#containers/AsyncComponent.ts';
import { useAllRegistrationPeriods, useFetchAllRegistrationPeriods } from '#hooks/networking/useFetchRegistrationPeriods';
import type { PlatformMember, RegistrationPeriod } from '@stamhoofd/structures';
import { GroupType, LimitedFilteredRequest, MemberPlatformMembership, MemberWithRegistrationsBlob, PlatformMembershipType } from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { computed, ref } from 'vue';
import LoadingBoxTransition from '#containers/LoadingBoxTransition.vue';
import PromiseView from '#containers/PromiseView.vue';
import { usePlatformMemberhipsObjectFetcher } from '#fetchers/usePlatformMembershipsObjectFetcher.ts';
import { ErrorBox } from '../../errors/ErrorBox';
import { useErrors } from '../../errors/useErrors';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { CenteredMessage } from '../../overlays/CenteredMessage';
import { Toast } from '@stamhoofd/frontend-notifications/Toast';
import { usePlatformFamilyManager } from '../PlatformFamilyManager';
import { SimpleError } from '@stamhoofd/common-errors';

const props = defineProps<{
    member: PlatformMember;
}>();

const present = usePresent();
const platformFamilyManager = usePlatformFamilyManager();
const deletingMemberships = ref(new Set());
const patchingMemberships = ref(new Set());
const platform = usePlatform();
const now = new Date();
const auth = useAuth();
const hasFull = auth.hasFullAccess();
const errors = useErrors();
const fetchPeriods = useFetchAllRegistrationPeriods();
fetchPeriods({ shouldRetry: true }).catch(e => errors.errorBox = new ErrorBox(e));
const periods = useAllRegistrationPeriods();
const organization = useOrganization();
const platformMembershipsFetcher = usePlatformMemberhipsObjectFetcher();

function isRegisteredAt(periodId: string, organizationId: string) {
    return props.member.filterRegistrations({
        types: [GroupType.Membership],
        periodId,
        organizationId,
        defaultAgeGroupIds: platform.value.config.defaultAgeGroups.filter(g => !!g.defaultMembershipTypeId).map(g => g.id),
    }).length > 0;
}

const memberships = computed(() => {
    return [...props.member.member.platformMemberships]
        .sort((a, b) => Sorter.stack(
            Sorter.byDateValue(b.startDate, a.startDate),
            Sorter.byDateValue(b.createdAt, a.createdAt),
        ));
});

const filteredPeriods = computed(() => {
    return periods.value?.filter(p => p.id === organization.value?.period?.period.id || (p.id === platform.value.period.id) || memberships.value.some(m => m.periodId === p.id)) ?? [];
});

function getMembershipsForPeriod(periodId: string) {
    return memberships.value.filter(m => m.periodId === periodId);
}

function getOrganizationName(membership: MemberPlatformMembership) {
    return props.member.organizations.find(o => o.id === membership.organizationId)?.name ?? $t('%wS');
}

async function addMembership(period: RegistrationPeriod) {
    await present({
        components: [
            AsyncComponent(() => import('../components/platform-membership/SelectPlatformMembershipView.vue'), {
                member: props.member,
                period,
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

// The API only returns memberships charged to the organization in scope
function canOpenMembership(membership: MemberPlatformMembership) {
    return !organization.value || membership.organizationId === organization.value.id;
}

async function openMembership(membership: MemberPlatformMembership) {
    if (!canOpenMembership(membership)) {
        return;
    }

    await present({
        components: [
            new ComponentWithProperties(NavigationController, {
                root: new ComponentWithProperties(PromiseView, {
                    promise: async () => {
                        const response = await platformMembershipsFetcher.fetch(new LimitedFilteredRequest({
                            filter: {
                                id: membership.id,
                            },
                            limit: 1,
                        }));
                        if (response.results.length === 0) {
                            throw new SimpleError({
                                code: 'membership_not_found',
                                message: 'Platform membership with id ' + membership.id + ' not found',
                                human: $t('%Zuq'),
                            });
                        }
                        return AsyncComponent(() => import('../../platform-memberships/PlatformMembershipView.vue'), {
                            platformMembership: response.results[0],
                        });
                    },
                }),
            }),
        ],
        modalDisplayStyle: 'popup',
    });
}

async function deleteMembership(membership: MemberPlatformMembership) {
    if (deletingMemberships.value.has(membership.id)) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%Zmy', { name: getMembershipType(membership).name }),
        confirmText: $t('%55'),
        destructive: true,
        availabilityDelay: 2_000,
    })) {
        return;
    }

    deletingMemberships.value.add(membership.id);

    try {
        // Execute an isolated patch
        const platformMembershipsPatch = new PatchableArray() as PatchableArrayAutoEncoder<MemberPlatformMembership>;
        platformMembershipsPatch.addDelete(membership.id);

        const patch = new PatchableArray() as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
        patch.addPatch(MemberWithRegistrationsBlob.patch({
            id: props.member.member.id,
            platformMemberships: platformMembershipsPatch,
        }));

        await platformFamilyManager.isolatedPatch([props.member], patch, false);

        Toast.success($t('%10P')).show();
    } catch (e) {
        Toast.fromError(e).show();
    }
    deletingMemberships.value.delete(membership.id);
}

async function unlockMembership(membership: MemberPlatformMembership) {
    if (patchingMemberships.value.has(membership.id)) {
        return;
    }

    if (!await CenteredMessage.confirm({
        title: $t('%Be'),
        confirmText: $t('%Bf'),
    })) {
        return;
    }

    patchingMemberships.value.add(membership.id);

    try {
        // Execute an isolated patch
        const platformMembershipsPatch = new PatchableArray() as PatchableArrayAutoEncoder<MemberPlatformMembership>;
        platformMembershipsPatch.addPatch(MemberPlatformMembership.patch({
            id: membership.id,
            locked: false,
        }));

        const patch = new PatchableArray() as PatchableArrayAutoEncoder<MemberWithRegistrationsBlob>;
        patch.addPatch(MemberWithRegistrationsBlob.patch({
            id: props.member.member.id,
            platformMemberships: platformMembershipsPatch,
        }));

        await platformFamilyManager.isolatedPatch([props.member], patch, false);

        Toast.success($t('%Bg')).show();
    } catch (e) {
        Toast.fromError(e).show();
    }
    patchingMemberships.value.delete(membership.id);
}

function getMembershipType(membership: MemberPlatformMembership) {
    return platform.value.config.membershipTypes.find(t => t.id === membership.membershipTypeId) ?? PlatformMembershipType.create({
        id: membership.membershipTypeId,
        name: $t('%Gr'),
    });
}
</script>
