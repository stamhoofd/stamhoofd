<template>
    <div class="hover-box container">
        <hr>
        <dl class="details-grid">
            <template v-if="member.member.anonymizedAt">
                <dt>{{ $t('%1Os') }}</dt>
                <dd class="style-description" data-testid="member-anonymized">
                    {{ $t('Geanonimiseerd lid') }}
                </dd>
            </template>
            <template v-else-if="member.patchedMember.details.name">
                <dt>{{ $t('%1Os') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.name }}</span>
                </dd>
            </template>

            <template v-if="member.patchedMember.details.memberNumber">
                <dt>{{ $t('%19j') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.memberNumber }}</span>
                </dd>
            </template>

            <template v-if="sgvSyncIsEnabled">
                <dt>{{ $t('%1Yp') }}</dt>
                <dd>
                    <span v-tooltip="$t('%1Wg')" class="style-tooltip">
                        {{ sgvSyncDate }}
                    </span>
                </dd>
            </template>

            <template v-if="member.member.anonymizedAt && member.patchedMember.details.birthDay">
                <!-- Only the year was kept: the day and month are 1 January -->
                <dt>{{ $t('Geboortejaar') }}</dt>
                <dd>{{ Formatter.luxon(member.patchedMember.details.birthDay).year }}</dd>
            </template>
            <template v-else-if="member.patchedMember.details.birthDay">
                <dt>{{ $t('%fn') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.birthDayFormatted }}</span> {{ $t('%fo', {age: member.patchedMember.details.age === null ? '' : member.patchedMember.details.age.toString()}) }}
                </dd>
            </template>

            <template v-if="member.patchedMember.details.trackingYear">
                <dt>{{ $t('%7w') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.trackingYear }}</span>
                </dd>
            </template>

            <template v-if="member.patchedMember.details.phone">
                <dt>{{ $t('%2k') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.phone }}</span>
                </dd>
            </template>

            <template v-if="member.patchedMember.details.email">
                <dt>{{ $t('%1FK') }} {{ member.patchedMember.details.alternativeEmails.length ? '1' : '' }}</dt>
                <dd>
                    <EmailAddress :email="props.member.patchedMember.details.email" />
                </dd>
            </template>

            <template v-for="(email, index) of member.patchedMember.details.alternativeEmails" :key="index">
                <dt>{{ $t('%1FK') }} {{ index + 2 }}</dt>
                <dd>
                    <EmailAddress :email="email" />
                </dd>
            </template>

            <template v-if="member.patchedMember.details.address">
                <dt>{{ $t('%Cn') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">
                        <!-- Erasing an address keeps only the postal code -->
                        <template v-if="member.patchedMember.details.address.street">
                            {{ member.patchedMember.details.address.street }} {{ member.patchedMember.details.address.number }}<br>
                        </template>
                        {{ member.patchedMember.details.address.postalCode }} {{ member.patchedMember.details.address.city }}
                        <template v-if="member.patchedMember.details.address.country !== currentCountry">
                            <br>{{ formatCountry(member.patchedMember.details.address.country) }}
                        </template>
                    </span>
                </dd>
            </template>

            <template v-if="member.patchedMember.details.uitpasNumberDetails">
                <dt>{{ $t('%wF') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.uitpasNumberDetails.uitpasNumber }}</span>
                </dd>
            </template>

            <template v-if="member.patchedMember.details.nationalRegisterNumber && member.patchedMember.details.nationalRegisterNumber !== NationalRegisterNumberOptOut">
                <dt>{{ $t('%wK') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ member.patchedMember.details.nationalRegisterNumber }}</span>
                </dd>
            </template>

            <template v-if="showLanguage">
                <dt>{{ $t('%14T') }}</dt>
                <dd>
                    {{ member.patchedMember.details.language ? LanguageHelper.getNativeName(member.patchedMember.details.language) : $t('%Zni') }}
                </dd>
            </template>

            <template v-if="member.member.createdAt">
                <dt>{{ $t('%1Jc') }}</dt>
                <dd>
                    <span v-copyable class="style-copyable">{{ formatDate(member.member.createdAt, true) }}</span>
                </dd>
            </template>
        </dl>
    </div>
</template>

<script setup lang="ts">
import { useSGVSync } from '#members/sgvSync.ts';
import type { PlatformMember } from '@stamhoofd/structures';
import { LanguageHelper, NationalRegisterNumberOptOut } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';
import { computed } from 'vue';
import EmailAddress from '../../../email/EmailAddress.vue';
import { useCountry } from '#hooks/useCountry.ts';
import { useShowMemberLanguage } from '../../hooks/useShowMemberLanguage';
import { useAuth } from '#hooks/useAuth.ts';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();

const auth = useAuth();
const isAdmin = auth.hasFullAccess();

const currentCountry = useCountry();
const showLanguage = useShowMemberLanguage(computed(() => props.member));
const { sgvSyncIsEnabled } = useSGVSync([props.member.member]);
const sgvSyncDate = computed(() => props.member.patchedMember.details.lastExternalSync ? Formatter.date(props.member.patchedMember.details.lastExternalSync, true) : $t('%1Io'));
</script>
