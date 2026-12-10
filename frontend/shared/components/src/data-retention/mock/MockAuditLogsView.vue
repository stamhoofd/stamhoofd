<template>
    <SaveView title="Logboek" :disabled="false" @save="() => {}">
        <h1>Logboek</h1>
        <p>Na de termijn worden regels uit het logboek verwijderd. Wordt iets verwijderd, zoals een lid, e-mail of account, dan verdwijnen de regels daarover meteen mee, ook als deze termijn nog niet verstreken is.</p>

        <STInputBox title="Verwijderen na">
            <DataRetentionMonthsInput v-model="base" />
        </STInputBox>

        <hr>
        <h2>Eigen termijn per soort</h2>
        <p>Vink aan welke logregels een andere termijn krijgen dan de rest van het logboek: langer, bijvoorbeeld om misbruik of fraude te onderzoeken, of korter, bijvoorbeeld omdat ze veel persoonsgegevens bevatten.</p>

        <STInputBox v-for="group of groups" :key="group.name" :title="group.name" class="max">
            <STList>
                <MockOverrideRow v-for="type of group.types" :key="type.id" v-model="type.months" :name="type.name" base-label="Zoals het logboek (2 jaar)" override-label="Eigen termijn" :start-months="120" />
            </STList>
        </STInputBox>

        <hr>
        <p class="style-description-small">
            Wijzigingen aan bewaartermijnen en de plannen om gegevens te wissen blijven altijd 5 jaar in het logboek staan.
        </p>
    </SaveView>
</template>

<script lang="ts" setup>
import { AuditLogType, getAuditLogTypeName } from '@stamhoofd/structures';
import { reactive, ref } from 'vue';

import STInputBox from '#inputs/STInputBox.vue';
import STList from '#layout/STList.vue';
import SaveView from '#navigation/SaveView.vue';
import DataRetentionMonthsInput from '../DataRetentionMonthsInput.vue';
import MockOverrideRow from './MockOverrideRow.vue';

const base = ref<number | null>(24);

const T = AuditLogType;
const groupDefinitions: [string, AuditLogType[]][] = [
    ['Leden', [T.MemberAdded, T.MemberEdited, T.MemberDeleted]],
    ['Inschrijvingen en uitnodigingen', [T.MemberRegistered, T.MemberUnregistered, T.RegistrationInvitationAdded, T.RegistrationInvitationDeleted]],
    ['Functies', [T.MemberResponsibilityRecordAdded, T.MemberResponsibilityRecordEdited, T.MemberResponsibilityRecordDeleted]],
    ['Aansluitingen', [T.MemberPlatformMembershipAdded, T.MemberPlatformMembershipEdited, T.MemberPlatformMembershipDeleted]],
    ['Beveiligingscodes', [T.MemberSecurityCodeUsed, T.MemberSecurityCodeFailed, T.MemberSecurityCodeRequested]],
    ['Groepen en wachtlijsten', [T.GroupAdded, T.GroupEdited, T.GroupDeleted, T.WaitingListAdded, T.WaitingListEdited, T.WaitingListDeleted]],
    ['Werkjaren', [T.RegistrationPeriodAdded, T.RegistrationPeriodEdited, T.RegistrationPeriodDeleted]],
    ['Activiteiten', [T.EventAdded, T.EventEdited, T.EventDeleted]],
    ['Kampmeldingen', [T.EventNotificationAdded, T.EventNotificationEdited, T.EventNotificationDeleted]],
    ['Webshops en bestellingen', [T.WebshopAdded, T.WebshopEdited, T.WebshopDeleted, T.OrderAdded, T.OrderEdited, T.OrderDeleted]],
    ['Betalingen en aanrekeningen', [T.PaymentAdded, T.PaymentEdited, T.PaymentDeleted, T.BalanceItemAdded, T.BalanceItemEdited, T.BalanceItemDeleted]],
    ['Documenten', [T.DocumentTemplateAdded, T.DocumentTemplateEdited, T.DocumentTemplateDeleted]],
    ['E-mails', [T.EmailSending, T.EmailSent, T.EmailPublished, T.EmailEdited, T.EmailDeleted, T.EmailTemplateAdded, T.EmailTemplateEdited, T.EmailTemplateDeleted]],
    ['Uitschrijvingen en bounces', [T.EmailAddressUnsubscribed, T.EmailAddressMarkedAsSpam, T.EmailAddressFraudComplaint, T.EmailAddressHardBounced, T.EmailAddressSoftBounced]],
    ['Accounts', [T.UserAdded, T.UserEdited, T.UserDeleted, T.UserTwoFactorMethodAdded, T.UserTwoFactorMethodDeleted, T.UserRecoveryCodesRegenerated, T.UserTwoFactorReset, T.UserImpersonated]],
    ['Vereniging en instellingen', [T.OrganizationAdded, T.OrganizationEdited, T.OrganizationDeleted, T.PlatformSettingsChanged, T.StripeAccountAdded, T.StripeAccountEdited, T.StripeAccountDeleted]],
    ['Andere', [T.Unknown]],
];

const longer = new Set<AuditLogType>([T.MemberSecurityCodeUsed, T.MemberSecurityCodeFailed, T.MemberSecurityCodeRequested]);

const groups = reactive(groupDefinitions.map(([name, types]) => ({
    name,
    types: types.map(type => ({ id: type, name: getAuditLogTypeName(type), months: longer.has(type) ? 60 : null as number | null })),
})));
</script>
