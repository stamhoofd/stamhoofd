<template>
    <div v-if="hasWarnings" class="hover-box container">
        <hr>
        <ul class="member-records">
            <li
                v-for="warning in sortedWarnings"
                :key="warning.id"
                :class="{ [warning.type]: true }"
                @click="handleWarningClick(warning)"
            >
                <span :class="'icon '+warning.icon" />
                <span class="text">
                    {{ warning.text }}
                    <a v-if="warning.inlineLink" class="inline-link" :href="warning.inlineLink.url" target="_blank" @click.stop>{{ warning.inlineLink.text }}</a>
                </span>
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
import { useDataPermissionSettings } from '#groups/hooks/useDataPermissionSettings.ts';
import { useFinancialSupportSettings } from '#groups/hooks/useFinancialSupportSettings.ts';
import { useAuth } from '#hooks/useAuth.ts';
import { useOrganization } from '#hooks/useOrganization.ts';
import { usePlatform } from '#hooks/usePlatform.ts';
import { LocalizedDomains } from '@stamhoofd/frontend-i18n/LocalizedDomains';
import { useSGVSync } from '#members/sgvSync.ts';
import type { MemberPlatformMembership, PlatformMember } from '@stamhoofd/structures';
import { AccessRight } from '@stamhoofd/types/AccessRight';
import { PermissionLevel } from '@stamhoofd/types/PermissionLevel';
import { JudicialRecordHelper, JudicialRecordStatus, MembershipStatus, RecordAnswer, RecordWarning, RecordWarningType, TranslatedString } from '@stamhoofd/structures';
import { Formatter, Sorter } from '@stamhoofd/utility';
import { computed } from 'vue';
import { useIsPropertyEnabled } from '../../hooks/useIsPropertyRequired';

defineOptions({
    inheritAttrs: false,
});

const props = defineProps<{
    member: PlatformMember;
}>();
const auth = useAuth();
const isPropertyEnabled = useIsPropertyEnabled(computed(() => props.member), false);
const organization = useOrganization();
const { sgvSyncMemberWarnings, sgvSyncHandleWarningClick } = useSGVSync(computed(() => [props.member.member]));

// Possible the member didn't fill in the answers yet
const autoCompletedAnswers = computed(() => {
    const { categories: recordCategories } = props.member.getEnabledRecordCategories({
        checkPermissions: {
            user: auth.user!,
            level: PermissionLevel.Read,
        },
        scopeOrganization: organization.value,
    });
    const allRecords = recordCategories.flatMap(category => category.getAllFilteredRecords(props.member));
    const answerClone: typeof props.member.patchedMember.details.recordAnswers = new Map();

    for (const record of allRecords) {
        const answer = props.member.patchedMember.details.recordAnswers.get(record.id);
        if (!answer) {
            answerClone.set(record.id, RecordAnswer.createDefaultAnswer(record));
        } else {
            answerClone.set(record.id, answer);
        }
    }

    return answerClone;
});

const platform = usePlatform();

/** Null unless the judicial record status is one that asks someone to do something about it. */
const judicialRecordStatusWarning = computed(() => {
    const mayRead = auth.isOwnMember(props.member) || auth.hasMemberAccessRight(props.member, AccessRight.MemberViewJudicialRecord);

    if (!mayRead || !JudicialRecordHelper.asksForExtract({ platform: platform.value, organization: organization.value })) {
        return null;
    }

    switch (props.member.judicialRecord.status) {
        case JudicialRecordStatus.Required:
            return $t('%aB2');
        case JudicialRecordStatus.TemporarilyRejected:
            return $t('%aDM');
        case JudicialRecordStatus.PermanentlyRejected:
            return $t('%aEf');
        default:
            return null;
    }
});

const { financialSupportSettings } = useFinancialSupportSettings();
const { dataPermissionSettings } = useDataPermissionSettings();

// A RecordWarning with an optional clickable "more info" link, or a place in this view to jump to
type MemberWarning = RecordWarning & {
    inlineLink?: { text: TranslatedString; url: string };
    anchor?: string;
};

const warnings = computed(() => {
    const warnings: MemberWarning[] = [];

    // The other warnings ask to change or complete the member, which is no longer possible
    const anonymizedAt = props.member.member.anonymizedAt;
    if (anonymizedAt) {
        warnings.push(RecordWarning.create({
            text: TranslatedString.create($t('De gegevens van dit lid werden gewist op {date} volgens de bewaartermijnen. Je kan het lid niet meer wijzigen of inschrijven.', { date: Formatter.date(anonymizedAt, true) })),
            type: RecordWarningType.Warning,
        }));
        return warnings;
    }

    for (const answer of autoCompletedAnswers.value.values()) {
        warnings.push(...answer.getWarnings());
    }

    if (isPropertyEnabled('financialSupport')) {
        if (props.member.patchedMember.details.shouldApplyReducedPrice) {
            warnings.push(RecordWarning.create({
                text: TranslatedString.create(financialSupportSettings.value.warningText),
                type: RecordWarningType.Info,
            }));
        }
    }

    if (isPropertyEnabled('dataPermission')) {
        if (props.member.patchedMember.details.dataPermissions && !props.member.patchedMember.details.dataPermissions.value) {
            warnings.push(RecordWarning.create({
                text: TranslatedString.create(dataPermissionSettings.value.warningText),
                type: RecordWarningType.Error,
            }));
        }
    }

    if (isPropertyEnabled('nationalRegisterNumber')) {
        if (props.member.patchedMember.details.severeDisability && props.member.patchedMember.details.age && props.member.needsTaxCertificateIfSevereDisability) {
            warnings.push(RecordWarning.create({
                text: TranslatedString.create($t('%Zpy')),
                type: RecordWarningType.Info,
            }));
        }
    }

    if (isPropertyEnabled('taxCertificates')) {
        if (props.member.patchedMember.details.parents.filter(p => p.isMemberTaxDependent).length > 1) {
            warnings.push(RecordWarning.create({
                text: TranslatedString.create($t('%Zt9')),
                type: RecordWarningType.Info,
            }));
        }
    }

    if (isPropertyEnabled('parents') && props.member.patchedMember.details.parents.length > 0) {
        if (props.member.patchedMember.details.parentsHaveAccess?.value === true) {
            if (props.member.patchedMember.details.defaultAge < 18) {
                warnings.push(RecordWarning.create({
                    text: TranslatedString.create($t('%1Hh')),
                    type: RecordWarningType.Info,
                }));
            } else {
                warnings.push(RecordWarning.create({
                    text: TranslatedString.create($t('%1Hi')),
                    type: RecordWarningType.Info,
                }));
            }
        } else if (props.member.patchedMember.details.parentsHaveAccess?.value === false) {
            if (props.member.patchedMember.details.defaultAge < 18) {
                warnings.push(RecordWarning.create({
                    text: TranslatedString.create($t('%1Hj')),
                    type: RecordWarningType.Info,
                }));
            }
        }
    }

    if (STAMHOOFD.userMode === 'platform') {
        if (props.member.membershipStatus === MembershipStatus.Trial) {
            warnings.push(RecordWarning.create({
                text: TranslatedString.create($t('%7z')),
                type: RecordWarningType.Info,
            }));
        }

        if (props.member.membershipStatus === MembershipStatus.Inactive) {
        // todo: check when temporal membership
            const nextMembership = getNextMembership();

            if (nextMembership) {
                warnings.push(RecordWarning.create({
                    text: TranslatedString.create($t('%Bh', { date: Formatter.date(nextMembership.startDate) })),
                    type: RecordWarningType.Warning,
                }));
            } else {
                warnings.push(RecordWarning.create({
                    text: TranslatedString.create($t('%5C')),
                    type: RecordWarningType.Error,
                }));
            }
        }

        if (props.member.membershipStatus === MembershipStatus.Expiring) {
            warnings.push(RecordWarning.create({
                text: TranslatedString.create($t('%5B')),
                type: RecordWarningType.Warning,
            }));
        }
    }

    // Only the statuses that ask someone to act. The rest is in the block at the bottom, which is where
    // the full status lives; this is the half that should not wait for someone to scroll.
    if (judicialRecordStatusWarning.value !== null) {
        const warning = RecordWarning.create({
            text: TranslatedString.create(judicialRecordStatusWarning.value),
            type: RecordWarningType.Error,
        }) as MemberWarning;
        warning.anchor = 'judicial-record';
        warnings.push(warning);
    }

    warnings.push(...sgvSyncMemberWarnings.value);

    if (
        props.member.patchedMember.details.getNotificationEmails().length === 0
        && props.member.patchedMember.details.getPhoneNumbersForVerification().length === 0
    ) {
        const warning = RecordWarning.create({
            text: TranslatedString.create($t('%Zxf', { firstName: props.member.patchedMember.firstName || $t('Dit lid') })),
            type: RecordWarningType.Warning,
        }) as MemberWarning;
        warning.inlineLink = {
            text: TranslatedString.create($t('%19t')),
            url: LocalizedDomains.getDocs('bestaande-leden-toelaten'),
        };
        warnings.push(warning);
    }

    return warnings;
});
const hasWarnings = computed(() => warnings.value.length > 0);
const sortedWarnings = computed(() => warnings.value.slice().sort(RecordWarning.sort));

const getNextMembership = (): MemberPlatformMembership | null => {
    const now = new Date().getTime();
    const nextMemberships = [...props.member.member.platformMemberships]
        .filter(m => m.startDate.getTime() >= now)
        .sort((a, b) => Sorter.stack(
            Sorter.byDateValue(b.startDate, a.startDate),
            Sorter.byDateValue(b.createdAt, a.createdAt),
        ));

    if (nextMemberships.length > 0) {
        return nextMemberships[0];
    }//

    return null;
};
function handleWarningClick(warning: MemberWarning) {
    if (warning.inlineLink) {
        window.open(warning.inlineLink.url, '_blank', 'noopener');
        return;
    }

    if (warning.anchor) {
        document.getElementById(warning.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }

    sgvSyncHandleWarningClick(warning);
}
</script>
