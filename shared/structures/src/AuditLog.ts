import { logs } from '@opentelemetry/api';
import {
    ArrayDecoder,
    AutoEncoder,
    DateDecoder,
    EnumDecoder,
    field,
    MapDecoder,
    StringDecoder,
    StringOrNumberDecoder,
} from '@stamhoofd/common-encoding';
import { reportException } from '@stamhoofd/common-errors';
import { Formatter } from '@stamhoofd/utility';
import type { RenderContext } from './AuditLogRenderer.js';
import { renderTemplate } from './AuditLogRenderer.js';
import { AuditLogReplacement } from './AuditLogReplacement.js';
import { NamedObject } from './Event.js';

const logger = logs.getLogger('@stamhoofd/structures');

export enum AuditLogSource {
    User = 'User',
    System = 'System',

    /**
     * Caused by a change in payment status
     */
    Payment = 'Payment',

    /**
     * E.g. orders placed via a webshop.
     */
    Anonymous = 'Anonymous',
}

export enum AuditLogType {
    /**
     * Used for legacy logs
     */
    Unknown = 'Unknown',
    MemberRegistered = 'MemberRegistered',
    MemberUnregistered = 'MemberUnregistered',
    PlatformSettingsChanged = 'PlatformSettingsChanged',

    OrganizationAdded = 'OrganizationAdded',
    OrganizationDeleted = 'OrganizationDeleted',
    OrganizationEdited = 'OrganizationEdited',

    // Events
    EventEdited = 'EventEdited',
    EventAdded = 'EventAdded',
    EventDeleted = 'EventDeleted',

    // Members
    MemberEdited = 'MemberEdited',
    MemberAdded = 'MemberAdded',
    MemberDeleted = 'MemberDeleted',

    // Groups
    GroupEdited = 'GroupEdited',
    GroupAdded = 'GroupAdded',
    GroupDeleted = 'GroupDeleted',

    // Webshops
    WebshopEdited = 'WebshopEdited',
    WebshopAdded = 'WebshopAdded',
    WebshopDeleted = 'WebshopDeleted',

    // Waiting lists
    WaitingListEdited = 'WaitingListEdited',
    WaitingListAdded = 'WaitingListAdded',
    WaitingListDeleted = 'WaitingListDeleted',

    // Periods
    RegistrationPeriodEdited = 'RegistrationPeriodEdited',
    RegistrationPeriodAdded = 'RegistrationPeriodAdded',
    RegistrationPeriodDeleted = 'RegistrationPeriodDeleted',

    // Stripe
    StripeAccountAdded = 'StripeAccountAdded',
    StripeAccountDeleted = 'StripeAccountDeleted',
    StripeAccountEdited = 'StripeAccountEdited',

    // Orders
    OrderAdded = 'OrderAdded',
    OrderEdited = 'OrderEdited',
    OrderDeleted = 'OrderDeleted',

    // Payment
    PaymentAdded = 'PaymentAdded',
    PaymentEdited = 'PaymentEdited',
    PaymentDeleted = 'PaymentDeleted',

    // Balance items
    BalanceItemAdded = 'BalanceItemAdded',
    BalanceItemEdited = 'BalanceItemEdited',
    BalanceItemDeleted = 'BalanceItemDeleted',

    // Document templates
    DocumentTemplateAdded = 'DocumentTemplateAdded',
    DocumentTemplateEdited = 'DocumentTemplateEdited',
    DocumentTemplateDeleted = 'DocumentTemplateDeleted',

    // Users
    UserAdded = 'UserAdded',
    UserEdited = 'UserEdited',
    UserDeleted = 'UserDeleted',

    // Two-factor authentication
    UserTwoFactorMethodAdded = 'UserTwoFactorMethodAdded',
    UserTwoFactorMethodDeleted = 'UserTwoFactorMethodDeleted',
    UserRecoveryCodesRegenerated = 'UserRecoveryCodesRegenerated',

    /**
     * An administrator removed all the two-factor methods of another user
     */
    UserTwoFactorReset = 'UserTwoFactorReset',

    // Data retention
    DataRetentionPolicyChanged = 'DataRetentionPolicyChanged',
    DataRetentionPlanRecorded = 'DataRetentionPlanRecorded',
    DataRetentionPlanExecuted = 'DataRetentionPlanExecuted',

    // Impersonation
    UserImpersonated = 'UserImpersonated',

    // MemberResponsibilityRecord
    MemberResponsibilityRecordAdded = 'MemberResponsibilityRecordAdded',
    MemberResponsibilityRecordEdited = 'MemberResponsibilityRecordEdited',
    MemberResponsibilityRecordDeleted = 'MemberResponsibilityRecordDeleted',

    // MemberPlatformMembership
    MemberPlatformMembershipAdded = 'MemberPlatformMembershipAdded',
    MemberPlatformMembershipEdited = 'MemberPlatformMembershipEdited',
    MemberPlatformMembershipDeleted = 'MemberPlatformMembershipDeleted',

    // Security code
    MemberSecurityCodeUsed = 'MemberSecurityCodeUsed',
    MemberSecurityCodeFailed = 'MemberSecurityCodeFailed',
    MemberSecurityCodeRequested = 'MemberSecurityCodeRequested',

    // Email
    EmailSent = 'EmailSent',
    EmailSending = 'EmailSending',
    EmailPublished = 'EmailPublished',
    EmailEdited = 'EmailEdited',
    EmailDeleted = 'EmailDeleted',

    // Marked as spam events
    EmailAddressMarkedAsSpam = 'EmailAddressMarkedAsSpam',
    EmailAddressHardBounced = 'EmailAddressHardBounced',
    EmailAddressSoftBounced = 'EmailAddressSoftBounced',
    EmailAddressUnsubscribed = 'EmailAddressUnsubscribed',
    EmailAddressFraudComplaint = 'EmailAddressFraudComplaint',

    EmailTemplateAdded = 'EmailTemplateAdded',
    EmailTemplateEdited = 'EmailTemplateEdited',
    EmailTemplateDeleted = 'EmailTemplateDeleted',

    // Registration invitations
    RegistrationInvitationAdded = 'RegistrationInvitationAdded',
    RegistrationInvitationDeleted = 'RegistrationInvitationDeleted',

    // Event notifications
    EventNotificationAdded = 'EventNotificationAdded',
    EventNotificationEdited = 'EventNotificationEdited',
    EventNotificationDeleted = 'EventNotificationDeleted',
}

/**
 * Logs about the retention terms themselves. They are kept for a fixed 5 years: the retention term of the audit log never applies to them,
 * so nobody can shorten a term and remove the proof of that change at the same time.
 */
export const FixedRetentionAuditLogTypes: AuditLogType[] = [
    AuditLogType.DataRetentionPolicyChanged,
    AuditLogType.DataRetentionPlanRecorded,
    AuditLogType.DataRetentionPlanExecuted,
];

/**
 * Groups of audit log types, in the order of the screen of the retention terms.
 */
export enum AuditLogTypeGroup {
    Members = 'Members',
    Registrations = 'Registrations',
    Responsibilities = 'Responsibilities',
    PlatformMemberships = 'PlatformMemberships',
    SecurityCodes = 'SecurityCodes',
    Groups = 'Groups',
    RegistrationPeriods = 'RegistrationPeriods',
    Events = 'Events',
    EventNotifications = 'EventNotifications',
    Webshops = 'Webshops',
    Payments = 'Payments',
    Documents = 'Documents',
    Emails = 'Emails',
    EmailAddresses = 'EmailAddresses',
    Users = 'Users',
    Organization = 'Organization',
    Other = 'Other',
}

/**
 * A type without a group (e.g. a new type) is in Other.
 */
export function getAuditLogTypeGroup(type: AuditLogType): AuditLogTypeGroup {
    switch (type) {
        case AuditLogType.MemberAdded:
        case AuditLogType.MemberEdited:
        case AuditLogType.MemberDeleted:
            return AuditLogTypeGroup.Members;

        case AuditLogType.MemberRegistered:
        case AuditLogType.MemberUnregistered:
        case AuditLogType.RegistrationInvitationAdded:
        case AuditLogType.RegistrationInvitationDeleted:
            return AuditLogTypeGroup.Registrations;

        case AuditLogType.MemberResponsibilityRecordAdded:
        case AuditLogType.MemberResponsibilityRecordEdited:
        case AuditLogType.MemberResponsibilityRecordDeleted:
            return AuditLogTypeGroup.Responsibilities;

        case AuditLogType.MemberPlatformMembershipAdded:
        case AuditLogType.MemberPlatformMembershipEdited:
        case AuditLogType.MemberPlatformMembershipDeleted:
            return AuditLogTypeGroup.PlatformMemberships;

        case AuditLogType.MemberSecurityCodeUsed:
        case AuditLogType.MemberSecurityCodeFailed:
        case AuditLogType.MemberSecurityCodeRequested:
            return AuditLogTypeGroup.SecurityCodes;

        case AuditLogType.GroupAdded:
        case AuditLogType.GroupEdited:
        case AuditLogType.GroupDeleted:
        case AuditLogType.WaitingListAdded:
        case AuditLogType.WaitingListEdited:
        case AuditLogType.WaitingListDeleted:
            return AuditLogTypeGroup.Groups;

        case AuditLogType.RegistrationPeriodAdded:
        case AuditLogType.RegistrationPeriodEdited:
        case AuditLogType.RegistrationPeriodDeleted:
            return AuditLogTypeGroup.RegistrationPeriods;

        case AuditLogType.EventAdded:
        case AuditLogType.EventEdited:
        case AuditLogType.EventDeleted:
            return AuditLogTypeGroup.Events;

        case AuditLogType.EventNotificationAdded:
        case AuditLogType.EventNotificationEdited:
        case AuditLogType.EventNotificationDeleted:
            return AuditLogTypeGroup.EventNotifications;

        case AuditLogType.WebshopAdded:
        case AuditLogType.WebshopEdited:
        case AuditLogType.WebshopDeleted:
        case AuditLogType.OrderAdded:
        case AuditLogType.OrderEdited:
        case AuditLogType.OrderDeleted:
            return AuditLogTypeGroup.Webshops;

        case AuditLogType.PaymentAdded:
        case AuditLogType.PaymentEdited:
        case AuditLogType.PaymentDeleted:
        case AuditLogType.BalanceItemAdded:
        case AuditLogType.BalanceItemEdited:
        case AuditLogType.BalanceItemDeleted:
            return AuditLogTypeGroup.Payments;

        case AuditLogType.DocumentTemplateAdded:
        case AuditLogType.DocumentTemplateEdited:
        case AuditLogType.DocumentTemplateDeleted:
            return AuditLogTypeGroup.Documents;

        case AuditLogType.EmailSending:
        case AuditLogType.EmailSent:
        case AuditLogType.EmailPublished:
        case AuditLogType.EmailEdited:
        case AuditLogType.EmailDeleted:
        case AuditLogType.EmailTemplateAdded:
        case AuditLogType.EmailTemplateEdited:
        case AuditLogType.EmailTemplateDeleted:
            return AuditLogTypeGroup.Emails;

        case AuditLogType.EmailAddressUnsubscribed:
        case AuditLogType.EmailAddressMarkedAsSpam:
        case AuditLogType.EmailAddressFraudComplaint:
        case AuditLogType.EmailAddressHardBounced:
        case AuditLogType.EmailAddressSoftBounced:
            return AuditLogTypeGroup.EmailAddresses;

        case AuditLogType.UserAdded:
        case AuditLogType.UserEdited:
        case AuditLogType.UserDeleted:
        case AuditLogType.UserTwoFactorMethodAdded:
        case AuditLogType.UserTwoFactorMethodDeleted:
        case AuditLogType.UserRecoveryCodesRegenerated:
        case AuditLogType.UserTwoFactorReset:
        case AuditLogType.UserImpersonated:
            return AuditLogTypeGroup.Users;

        case AuditLogType.OrganizationAdded:
        case AuditLogType.OrganizationEdited:
        case AuditLogType.OrganizationDeleted:
        case AuditLogType.PlatformSettingsChanged:
        case AuditLogType.StripeAccountAdded:
        case AuditLogType.StripeAccountEdited:
        case AuditLogType.StripeAccountDeleted:
            return AuditLogTypeGroup.Organization;

        default:
            return AuditLogTypeGroup.Other;
    }
}

export function getAuditLogTypeGroupName(group: AuditLogTypeGroup): string {
    switch (group) {
        case AuditLogTypeGroup.Members:
            return $t('Leden');
        case AuditLogTypeGroup.Registrations:
            return $t('Inschrijvingen en uitnodigingen');
        case AuditLogTypeGroup.Responsibilities:
            return $t('Functies');
        case AuditLogTypeGroup.PlatformMemberships:
            return $t('Aansluitingen');
        case AuditLogTypeGroup.SecurityCodes:
            return $t('Beveiligingscodes');
        case AuditLogTypeGroup.Groups:
            return $t('Groepen en wachtlijsten');
        case AuditLogTypeGroup.RegistrationPeriods:
            return $t('Werkjaren');
        case AuditLogTypeGroup.Events:
            return $t('Activiteiten');
        case AuditLogTypeGroup.EventNotifications:
            return $t('Kampmeldingen');
        case AuditLogTypeGroup.Webshops:
            return $t('Webshops en bestellingen');
        case AuditLogTypeGroup.Payments:
            return $t('Betalingen en aanrekeningen');
        case AuditLogTypeGroup.Documents:
            return $t('Documenten');
        case AuditLogTypeGroup.Emails:
            return $t('E-mails');
        case AuditLogTypeGroup.EmailAddresses:
            return $t('Uitschrijvingen en bounces');
        case AuditLogTypeGroup.Users:
            return $t('Accounts');
        case AuditLogTypeGroup.Organization:
            return $t('Vereniging en instellingen');
        case AuditLogTypeGroup.Other:
            return $t('Andere');
    }
}

export function getAuditLogTypeName(type: AuditLogType): string {
    switch (type) {
        case AuditLogType.MemberEdited:
            return $t('%a6E');
        case AuditLogType.MemberAdded:
            return $t('%a21');
        case AuditLogType.MemberDeleted:
            return $t('%a2P');
        case AuditLogType.MemberRegistered:
            return $t('%1EI');
        case AuditLogType.MemberUnregistered:
            return $t('%a5Q');
        case AuditLogType.Unknown:
            return $t('%a1W');
        case AuditLogType.PlatformSettingsChanged:
            return $t('%a4O');
        case AuditLogType.OrganizationEdited:
            return $t('%a4w');
        case AuditLogType.OrganizationAdded:
            return $t('%a8b');
        case AuditLogType.OrganizationDeleted:
            return $t('%a3q');
        case AuditLogType.EventEdited:
            return $t('%a5Z');
        case AuditLogType.EventAdded:
            return $t('%a59');
        case AuditLogType.EventDeleted:
            return $t('%a5N');
        case AuditLogType.GroupEdited:
            return $t('%a7v');
        case AuditLogType.GroupAdded:
            return $t('%a81');
        case AuditLogType.GroupDeleted:
            return $t('%a0N');
        case AuditLogType.WaitingListEdited:
            return $t('%a1X');
        case AuditLogType.WaitingListAdded:
            return $t('%a2d');
        case AuditLogType.WaitingListDeleted:
            return $t('%a8w');
        case AuditLogType.RegistrationPeriodEdited:
            return $t('%a4U');
        case AuditLogType.RegistrationPeriodAdded:
            return $t('%a89');
        case AuditLogType.RegistrationPeriodDeleted:
            return $t('%a5S');
        case AuditLogType.StripeAccountAdded:
            return $t('%a9A');
        case AuditLogType.StripeAccountDeleted:
            return $t('%a1E');
        case AuditLogType.StripeAccountEdited:
            return $t('%a7S');
        case AuditLogType.WebshopEdited:
            return $t('%a6c');
        case AuditLogType.WebshopAdded:
            return $t('%a9C');
        case AuditLogType.WebshopDeleted:
            return $t('%a1K');
        case AuditLogType.OrderAdded:
            return $t('%a8x');
        case AuditLogType.OrderEdited:
            return $t('%a0a');
        case AuditLogType.OrderDeleted:
            return $t('%a6l');
        case AuditLogType.PaymentAdded:
            return $t('%a3p');
        case AuditLogType.PaymentEdited:
            return $t('%a9X');
        case AuditLogType.PaymentDeleted:
            return $t('%a0e');
        case AuditLogType.BalanceItemAdded:
            return $t('%a7B');
        case AuditLogType.BalanceItemEdited:
            return $t('%a2r');
        case AuditLogType.BalanceItemDeleted:
            return $t('%a8s');
        case AuditLogType.DocumentTemplateAdded:
            return $t('%a1i');
        case AuditLogType.DocumentTemplateEdited:
            return $t('%a9Y');
        case AuditLogType.DocumentTemplateDeleted:
            return $t('%a15');
        case AuditLogType.UserAdded:
            return $t('%a4p');
        case AuditLogType.UserEdited:
            return $t('%a0K');
        case AuditLogType.UserDeleted:
            return $t('%a4D');

        case AuditLogType.UserTwoFactorMethodAdded:
            return $t('%ZhN');
        case AuditLogType.UserTwoFactorMethodDeleted:
            return $t('%Zhl');
        case AuditLogType.UserRecoveryCodesRegenerated:
            return $t('%ZgW');
        case AuditLogType.UserTwoFactorReset:
            return $t('%a9s');

        case AuditLogType.DataRetentionPolicyChanged:
            return $t('Gewijzigde bewaartermijnen');
        case AuditLogType.DataRetentionPlanRecorded:
            return $t('Vastgelegde plannen van bewaartermijnen');
        case AuditLogType.DataRetentionPlanExecuted:
            return $t('Uitgevoerde plannen van bewaartermijnen');

        case AuditLogType.UserImpersonated:
            return $t('%Zn3');

        case AuditLogType.MemberResponsibilityRecordAdded:
            return $t('%a2e');
        case AuditLogType.MemberResponsibilityRecordEdited:
            return $t('%a8j');
        case AuditLogType.MemberResponsibilityRecordDeleted:
            return $t('%8u');

        case AuditLogType.MemberPlatformMembershipAdded:
            return $t('%Gf');
        case AuditLogType.MemberPlatformMembershipEdited:
            return $t('%a4f');
        case AuditLogType.MemberPlatformMembershipDeleted:
            return $t('%a7V');

        case AuditLogType.EmailSent:
            return $t('%a2b');
        case AuditLogType.EmailSending:
            return $t('%a99');
        case AuditLogType.EmailPublished:
            return $t('%a6W');
        case AuditLogType.EmailEdited:
            return $t('%a1k');
        case AuditLogType.EmailDeleted:
            return $t('%a7d');

        case AuditLogType.EmailAddressMarkedAsSpam:
            return $t('%a7f');
        case AuditLogType.EmailAddressHardBounced:
            return $t('%a0g');
        case AuditLogType.EmailAddressSoftBounced:
            return $t('%a7R');
        case AuditLogType.EmailAddressUnsubscribed:
            return $t('%a0R');

        case AuditLogType.EmailTemplateAdded:
            return $t('%a9O');
        case AuditLogType.EmailTemplateEdited:
            return $t('%a9N');
        case AuditLogType.EmailTemplateDeleted:
            return $t('%a1B');

        case AuditLogType.EmailAddressFraudComplaint:
            return $t('%a1R');

        case AuditLogType.MemberSecurityCodeUsed:
            return $t('%a41');

        case AuditLogType.MemberSecurityCodeFailed:
            return $t('%a0Q');

        case AuditLogType.MemberSecurityCodeRequested:
            return $t('%a9E');

        case AuditLogType.RegistrationInvitationAdded:
            return $t('%a2N');
        case AuditLogType.RegistrationInvitationDeleted:
            return $t('%a2O');
        case AuditLogType.EventNotificationAdded:
            return $t('%a6e');
        case AuditLogType.EventNotificationEdited:
            return $t('%a7O');
        case AuditLogType.EventNotificationDeleted:
            return $t('%a8W');
    }
}

export function getAuditLogTypeIcon(type: AuditLogType): [icon: string, subIcon?: string] {
    switch (type) {
        case AuditLogType.MemberEdited:
            return ['user', 'edit stroke'];
        case AuditLogType.MemberAdded:
            return ['user', 'add green'];
        case AuditLogType.MemberDeleted:
            return ['user', 'trash red stroke'];
        case AuditLogType.MemberRegistered:
            return ['membership-filled', 'success'];
        case AuditLogType.MemberUnregistered:
            return ['membership-filled', 'canceled red'];
        case AuditLogType.PlatformSettingsChanged:
            return ['flag', 'settings stroke'];

        case AuditLogType.OrganizationEdited:
            return ['flag'];
        case AuditLogType.OrganizationAdded:
            return ['flag', 'add green'];
        case AuditLogType.OrganizationDeleted:
            return ['flag', 'trash red stroke'];

        case AuditLogType.Unknown:
            return ['history'];

        case AuditLogType.EventEdited:
            return ['calendar', 'edit stroke'];
        case AuditLogType.EventAdded:
            return ['calendar', 'add green'];
        case AuditLogType.EventDeleted:
            return ['calendar', 'trash red stroke'];

        case AuditLogType.GroupEdited:
            return ['group', 'edit stroke'];
        case AuditLogType.GroupAdded:
            return ['group', 'add green'];
        case AuditLogType.GroupDeleted:
            return ['group', 'trash red stroke'];

        case AuditLogType.WaitingListEdited:
            return ['hourglass', 'edit stroke'];
        case AuditLogType.WaitingListAdded:
            return ['hourglass', 'add green'];
        case AuditLogType.WaitingListDeleted:
            return ['hourglass', 'trash red stroke'];

        case AuditLogType.RegistrationPeriodEdited:
            return ['history', 'edit stroke'];
        case AuditLogType.RegistrationPeriodAdded:
            return ['history', 'add green'];
        case AuditLogType.RegistrationPeriodDeleted:
            return ['history', 'trash red stroke'];

        case AuditLogType.StripeAccountAdded:
            return ['stripe', 'add green'];
        case AuditLogType.StripeAccountDeleted:
            return ['stripe', 'trash red stroke'];
        case AuditLogType.StripeAccountEdited:
            return ['stripe', 'edit stroke'];

        case AuditLogType.WebshopEdited:
            return ['basket', 'edit stroke'];
        case AuditLogType.WebshopAdded:
            return ['basket', 'add green'];
        case AuditLogType.WebshopDeleted:
            return ['basket', 'trash red stroke'];
        case AuditLogType.OrderAdded:
            return ['basket', 'add green'];
        case AuditLogType.OrderEdited:
            return ['basket', 'edit stroke'];
        case AuditLogType.OrderDeleted:
            return ['basket', 'trash red stroke'];

        case AuditLogType.PaymentAdded:
            return ['card', 'add green'];
        case AuditLogType.PaymentEdited:
            return ['card', 'edit stroke'];
        case AuditLogType.PaymentDeleted:
            return ['card', 'trash red stroke'];

        case AuditLogType.BalanceItemAdded:
            return ['calculator', 'add green'];
        case AuditLogType.BalanceItemEdited:
            return ['calculator', 'edit stroke'];
        case AuditLogType.BalanceItemDeleted:
            return ['calculator', 'trash red stroke'];

        case AuditLogType.DocumentTemplateAdded:
            return ['file', 'add green'];
        case AuditLogType.DocumentTemplateEdited:
            return ['file', 'edit stroke'];
        case AuditLogType.DocumentTemplateDeleted:
            return ['file', 'trash red stroke'];

        case AuditLogType.UserAdded:
            return ['user', 'add green'];
        case AuditLogType.UserEdited:
            return ['user', 'edit stroke'];
        case AuditLogType.UserDeleted:
            return ['user', 'trash red stroke'];

        case AuditLogType.UserTwoFactorMethodAdded:
            return ['key', 'add green'];
        case AuditLogType.UserTwoFactorMethodDeleted:
            return ['key', 'trash red stroke'];
        case AuditLogType.UserRecoveryCodesRegenerated:
            return ['recovery-keys', 'sync stroke'];
        case AuditLogType.UserTwoFactorReset:
            return ['key', 'trash red stroke'];

        case AuditLogType.DataRetentionPolicyChanged:
            return ['privacy', 'edit stroke'];
        case AuditLogType.DataRetentionPlanRecorded:
            return ['privacy', 'clock stroke'];
        case AuditLogType.DataRetentionPlanExecuted:
            return ['privacy', 'trash red stroke'];

        case AuditLogType.UserImpersonated:
            return ['user', 'eye'];

        case AuditLogType.MemberResponsibilityRecordAdded:
            return ['star', 'add green'];
        case AuditLogType.MemberResponsibilityRecordEdited:
            return ['star', 'edit stroke'];
        case AuditLogType.MemberResponsibilityRecordDeleted:
            return ['star', 'trash red stroke'];

        case AuditLogType.MemberPlatformMembershipAdded:
            return ['membership-filled', 'add green'];
        case AuditLogType.MemberPlatformMembershipEdited:
            return ['membership-filled', 'edit stroke'];
        case AuditLogType.MemberPlatformMembershipDeleted:
            return ['membership-filled', 'trash red stroke'];

        case AuditLogType.EmailSent:
            return ['email', 'send primary stroke'];
        case AuditLogType.EmailSending:
            return ['email', 'clock stroke'];
        case AuditLogType.EmailPublished:
            return ['email', 'earth primary'];
        case AuditLogType.EmailEdited:
            return ['email', 'edit stroke'];
        case AuditLogType.EmailDeleted:
            return ['email', 'trash red stroke'];

        case AuditLogType.EmailAddressMarkedAsSpam:
            return ['email', 'error red stroke'];
        case AuditLogType.EmailAddressHardBounced:
            return ['email', 'error red stroke'];
        case AuditLogType.EmailAddressSoftBounced:
            return ['email', 'warning stroke'];
        case AuditLogType.EmailAddressUnsubscribed:
            return ['email', 'disabled red stroke'];
        case AuditLogType.EmailAddressFraudComplaint:
            return ['email', 'error red stroke'];

        case AuditLogType.EmailTemplateAdded:
            return ['email-template', 'add green'];
        case AuditLogType.EmailTemplateEdited:
            return ['email-template', 'edit stroke'];
        case AuditLogType.EmailTemplateDeleted:
            return ['email-template', 'trash red stroke'];

        case AuditLogType.MemberSecurityCodeUsed:
            return ['key', 'success primary stroke'];

        case AuditLogType.MemberSecurityCodeFailed:
            return ['key', 'error red stroke'];

        case AuditLogType.MemberSecurityCodeRequested:
            return ['key', 'send stroke'];

        case AuditLogType.RegistrationInvitationAdded:
            return ['email', 'add green'];
        case AuditLogType.RegistrationInvitationDeleted:
            return ['email', 'trash red stroke'];
        case AuditLogType.EventNotificationAdded:
            return ['calendar', 'add green'];
        case AuditLogType.EventNotificationEdited:
            return ['calendar', 'edit stroke'];
        case AuditLogType.EventNotificationDeleted:
            return ['calendar', 'trash red stroke'];
    }
}

function getAuditLogTypeTitleTemplate(type: AuditLogType): string {
    switch (type) {
        case AuditLogType.MemberAdded:
            return $t('%a18');
        case AuditLogType.MemberDeleted:
            return $t('%a4d');
        case AuditLogType.MemberEdited:
            return $t('%a1D');
        case AuditLogType.MemberRegistered:
            return $t('%a7H');
        case AuditLogType.MemberUnregistered:
            return $t('%a0U');
        case AuditLogType.Unknown:
            return $t('%a1W');
        case AuditLogType.PlatformSettingsChanged:
            return $t('%a9D');

        case AuditLogType.OrganizationEdited:
            return $t(`%a2q`);

        case AuditLogType.OrganizationAdded:
            return $t('%1Mq');

        case AuditLogType.OrganizationDeleted:
            return $t('%1Mr');

        case AuditLogType.EventEdited:
            return $t('%a9T');

        case AuditLogType.EventAdded:
            return $t('%a9W');

        case AuditLogType.EventDeleted:
            return $t('%a86');

        case AuditLogType.GroupEdited:
            return $t('%a1H');

        case AuditLogType.GroupAdded:
            return $t('%a27');

        case AuditLogType.GroupDeleted:
            return $t('%a5g');

        case AuditLogType.WaitingListEdited:
            return $t('%a3S');

        case AuditLogType.WaitingListAdded:
            return $t('%a10');

        case AuditLogType.WaitingListDeleted:
            return $t('%a5l');

        case AuditLogType.RegistrationPeriodEdited:
            return $t('%a6s');

        case AuditLogType.RegistrationPeriodAdded:
            return $t('%a7g');

        case AuditLogType.RegistrationPeriodDeleted:
            return $t('%a8T');

        case AuditLogType.StripeAccountAdded:
            return $t('%a96');
        case AuditLogType.StripeAccountDeleted:
            return $t('%a3P');
        case AuditLogType.StripeAccountEdited:
            return $t('%a0x');

        case AuditLogType.WebshopEdited:
            return $t('%a0O');
        case AuditLogType.WebshopAdded:
            return $t('%a7K');
        case AuditLogType.WebshopDeleted:
            return $t('%a8o');

        case AuditLogType.OrderAdded:
            return $t('%a7Y');
        case AuditLogType.OrderEdited:
            return $t('%a3g');
        case AuditLogType.OrderDeleted:
            return $t('%a4e');

        case AuditLogType.PaymentAdded:
            return $t('%a75');
        case AuditLogType.PaymentEdited:
            return $t('%a0M');
        case AuditLogType.PaymentDeleted:
            return $t('%a4B');

        case AuditLogType.BalanceItemAdded:
            return $t('%a3d');
        case AuditLogType.BalanceItemEdited:
            return $t('%a3T');
        case AuditLogType.BalanceItemDeleted:
            return $t('%a2o');

        case AuditLogType.DocumentTemplateAdded:
            return $t('%a9P');
        case AuditLogType.DocumentTemplateEdited:
            return $t('%a1a');
        case AuditLogType.DocumentTemplateDeleted:
            return $t('%a1o');

        case AuditLogType.UserAdded:
            return $t('%a8h');
        case AuditLogType.UserEdited:
            return $t('%a5o');
        case AuditLogType.UserDeleted:
            return $t('%a82');

        case AuditLogType.UserTwoFactorMethodAdded:
            return $t('%Zhy');
        case AuditLogType.UserTwoFactorMethodDeleted:
            return $t('%Zhb');
        case AuditLogType.UserRecoveryCodesRegenerated:
            return $t('%ZgU');
        case AuditLogType.UserTwoFactorReset:
            return $t('%aA5');

        case AuditLogType.DataRetentionPolicyChanged:
            return $t(
                '{{u}} wijzigde de bewaartermijn van {{term}} van ‘{{before}}’ naar ‘{{after}}’',
            );
        case AuditLogType.DataRetentionPlanRecorded:
            return $t(
                'Plan van de bewaartermijnen vastgelegd, uit te voeren vanaf {{date}}: {{counts}}',
            );
        case AuditLogType.DataRetentionPlanExecuted:
            return $t('Plan van de bewaartermijnen uitgevoerd: {{counts}}');

        case AuditLogType.UserImpersonated:
            return $t('%Zms');

        case AuditLogType.MemberResponsibilityRecordAdded:
            return $t('%a84');
        case AuditLogType.MemberResponsibilityRecordEdited:
            return $t('%a6m');
        case AuditLogType.MemberResponsibilityRecordDeleted:
            return $t('%a39');

        case AuditLogType.MemberPlatformMembershipAdded:
            return $t('%a7o');
        case AuditLogType.MemberPlatformMembershipEdited:
            return $t('%a0i');
        case AuditLogType.MemberPlatformMembershipDeleted:
            return $t('%a0s');

        case AuditLogType.EmailSent:
            return $t(`%a4X`);

        case AuditLogType.EmailPublished:
            return $t('%a2X');

        case AuditLogType.EmailEdited:
            return $t('%a67');

        case AuditLogType.EmailDeleted:
            return $t('%a4k');

        case AuditLogType.EmailSending:
            return $t(`%a5E`);

        case AuditLogType.EmailAddressMarkedAsSpam:
            return $t(`%a2C`);

        case AuditLogType.EmailAddressFraudComplaint:
            return $t(`%a1F`);

        case AuditLogType.EmailAddressHardBounced:
            return $t(`%a2w`);

        case AuditLogType.EmailAddressSoftBounced:
            return $t(`%a2f`);

        case AuditLogType.EmailAddressUnsubscribed:
            return $t('%a4J');

        case AuditLogType.EmailTemplateAdded:
            return $t('%a8u');

        case AuditLogType.EmailTemplateEdited:
            return $t('%a3N');

        case AuditLogType.EmailTemplateDeleted:
            return $t('%a1q');

        case AuditLogType.MemberSecurityCodeUsed:
            return $t('%a6A');

        case AuditLogType.MemberSecurityCodeFailed:
            return $t('%a2W');

        case AuditLogType.MemberSecurityCodeRequested:
            return $t(`%a8S`);

        case AuditLogType.RegistrationInvitationAdded:
            return $t('%a76');
        case AuditLogType.RegistrationInvitationDeleted:
            return $t('%a8f');
        case AuditLogType.EventNotificationAdded:
            return $t('%a8r');
        case AuditLogType.EventNotificationEdited:
            return $t('%a6C');
        case AuditLogType.EventNotificationDeleted:
            return $t('%a0n');
    }
}

function getAuditLogTypeDescriptionTemplate(type: AuditLogType): string | undefined {
    switch (type) {
        case AuditLogType.EmailSent:
            return '{{html}}';

        case AuditLogType.EmailAddressMarkedAsSpam:
            return $t(`%a2p`);

        case AuditLogType.EmailAddressHardBounced:
            return $t(`%a9I`);

        case AuditLogType.EmailAddressSoftBounced:
            return $t(`%a51`);

        case AuditLogType.EmailAddressFraudComplaint:
            return $t(`%a83`);
    }
}

export function getAuditLogTypeReplacements(type: AuditLogType): string[] {
    switch (type) {
        case AuditLogType.MemberAdded:
        case AuditLogType.MemberEdited:
        case AuditLogType.MemberDeleted:
        case AuditLogType.MemberSecurityCodeUsed:
        case AuditLogType.MemberSecurityCodeFailed:
        case AuditLogType.MemberSecurityCodeRequested:
            return ['m'];
        case AuditLogType.MemberRegistered:
        case AuditLogType.MemberUnregistered:
        case AuditLogType.RegistrationInvitationAdded:
        case AuditLogType.RegistrationInvitationDeleted:
            return ['m', 'g'];
        case AuditLogType.EventNotificationAdded:
        case AuditLogType.EventNotificationEdited:
        case AuditLogType.EventNotificationDeleted:
            return ['n'];
        case AuditLogType.OrganizationEdited:
        case AuditLogType.OrganizationAdded:
        case AuditLogType.OrganizationDeleted:
            return ['org'];
        case AuditLogType.Unknown:
            return [];
        case AuditLogType.EventAdded:
        case AuditLogType.EventEdited:
        case AuditLogType.EventDeleted:
            return ['e'];
        case AuditLogType.GroupEdited:
        case AuditLogType.GroupAdded:
        case AuditLogType.GroupDeleted:
        case AuditLogType.WaitingListEdited:
        case AuditLogType.WaitingListAdded:
        case AuditLogType.WaitingListDeleted:
            return ['g'];

        case AuditLogType.RegistrationPeriodEdited:
        case AuditLogType.RegistrationPeriodAdded:
        case AuditLogType.RegistrationPeriodDeleted:
            return ['p'];

        case AuditLogType.StripeAccountAdded:
        case AuditLogType.StripeAccountDeleted:
        case AuditLogType.StripeAccountEdited:
            return ['a'];

        case AuditLogType.WebshopEdited:
        case AuditLogType.WebshopAdded:
        case AuditLogType.WebshopDeleted:
            return ['w'];

        case AuditLogType.OrderAdded:
        case AuditLogType.OrderEdited:
        case AuditLogType.OrderDeleted:
            return ['o', 'w'];

        case AuditLogType.PaymentAdded:
        case AuditLogType.PaymentEdited:
        case AuditLogType.PaymentDeleted:
            return ['p'];

        case AuditLogType.BalanceItemAdded:
        case AuditLogType.BalanceItemEdited:
        case AuditLogType.BalanceItemDeleted:
            return ['b', 'payer'];

        case AuditLogType.DocumentTemplateAdded:
        case AuditLogType.DocumentTemplateEdited:
        case AuditLogType.DocumentTemplateDeleted:
            return ['d'];

        case AuditLogType.UserAdded:
        case AuditLogType.UserEdited:
        case AuditLogType.UserDeleted:
        case AuditLogType.UserRecoveryCodesRegenerated:
        case AuditLogType.UserTwoFactorReset:
            return ['u'];

        case AuditLogType.UserTwoFactorMethodAdded:
        case AuditLogType.UserTwoFactorMethodDeleted:
            return ['u', 'method'];

        case AuditLogType.DataRetentionPolicyChanged:
            return ['u', 'term', 'before', 'after'];
        case AuditLogType.DataRetentionPlanRecorded:
            return ['date', 'counts'];
        case AuditLogType.DataRetentionPlanExecuted:
            return ['counts'];

        case AuditLogType.UserImpersonated:
            return ['u', 'u2'];

        case AuditLogType.MemberResponsibilityRecordAdded:
        case AuditLogType.MemberResponsibilityRecordEdited:
        case AuditLogType.MemberResponsibilityRecordDeleted:
            return ['r', 'm'];

        case AuditLogType.MemberPlatformMembershipAdded:
        case AuditLogType.MemberPlatformMembershipEdited:
        case AuditLogType.MemberPlatformMembershipDeleted:
            return ['pm', 'm'];

        case AuditLogType.EmailSent:
        case AuditLogType.EmailSending:
        case AuditLogType.EmailPublished:
        case AuditLogType.EmailEdited:
        case AuditLogType.EmailDeleted:
            return ['e'];

        case AuditLogType.EmailAddressMarkedAsSpam:
        case AuditLogType.EmailAddressHardBounced:
        case AuditLogType.EmailAddressSoftBounced:
        case AuditLogType.EmailAddressUnsubscribed:
        case AuditLogType.EmailAddressFraudComplaint:
            return ['e'];

        case AuditLogType.EmailTemplateAdded:
        case AuditLogType.EmailTemplateEdited:
        case AuditLogType.EmailTemplateDeleted:
            return ['e'];

        default:
            return [];
    }
}

export enum AuditLogPatchItemType {
    Added = 'Added',
    Removed = 'Removed',
    Changed = 'Changed',
    Reordered = 'Reordered',
}

export class AuditLogPatchItem extends AutoEncoder {
    @field({ field: 'k', decoder: AuditLogReplacement })
    key: AuditLogReplacement = AuditLogReplacement.empty();

    @field({ field: 'o', decoder: AuditLogReplacement, optional: true })
    oldValue?: AuditLogReplacement;

    @field({ field: 'v', decoder: AuditLogReplacement, optional: true })
    value?: AuditLogReplacement;

    @field({ field: 't', decoder: new EnumDecoder(AuditLogPatchItemType), optional: true })
    type?: AuditLogPatchItemType;

    autoType() {
        if (!this.oldValue && this.value) {
            this.type = AuditLogPatchItemType.Added;
        } else if (!this.value && this.oldValue) {
            this.type = AuditLogPatchItemType.Removed;
        } else {
            this.type = AuditLogPatchItemType.Changed;
        }
        return this;
    }
}

const helpers = new Map([
    [
        'plural',
        (context: RenderContext, object: any, singular: string, plural: string) => {
            if (object instanceof AuditLogReplacement) {
                if (object.count === undefined) {
                    return object.value === '1' ? [singular] : [plural];
                }
                return object.count === 1 ? [singular] : [plural];
            }
            return [object === 1 || object === '1' ? singular : plural];
        },
    ],
    [
        'capitalizeFirstLetter',
        (context: RenderContext, object: any) => {
            if (object instanceof AuditLogReplacement) {
                const clone = object.clone();
                clone.value = Formatter.capitalizeFirstLetter(clone.value);
                return [clone];
            }
            return [object];
        },
    ],
    [
        'if',
        (context: RenderContext, object: any, ...prefixes) => {
            if (object) {
                return [...prefixes];
            }
            return [];
        },
    ],
    [
        'unless',
        (context: RenderContext, object: any, ...prefixes) => {
            if (!object) {
                return [...prefixes];
            }
            return [];
        },
    ],
]);

export class AuditLog extends AutoEncoder {
    @field({ decoder: StringDecoder })
    id: string;

    @field({ decoder: new EnumDecoder(AuditLogSource), version: 350 })
    source: AuditLogSource;

    @field({ decoder: new EnumDecoder(AuditLogType) })
    type: AuditLogType;

    @field({ decoder: StringDecoder, nullable: true })
    organizationId: string | null = null;

    /**
     * The user who performed the action. Might get anonymized in case the user does not have permission to view who performed the action.
     */
    @field({ decoder: NamedObject, nullable: true })
    user: NamedObject | null;

    /**
     * IP address of the request that caused the action. Only set for platform admins with full access.
     */
    @field({ decoder: StringDecoder, nullable: true, version: 427 })
    ip: string | null = null;

    /**
     * The user who performed the action. Might get anonymized in case the user does not have permission to view who performed the action.
     */
    @field({ decoder: StringDecoder, nullable: true })
    objectId: string | null = null;

    /**
     * A custom description in case the patchList can't be used (try to avoid because these won't be translated)
     */
    @field({ decoder: StringDecoder })
    description: string = '';

    @field({ decoder: new MapDecoder(StringDecoder, AuditLogReplacement) })
    replacements: Map<string, AuditLogReplacement>;

    @field({ decoder: new MapDecoder(StringDecoder, StringOrNumberDecoder), version: 357 })
    meta: Map<string, string | number> = new Map();

    @field({ decoder: new ArrayDecoder(AuditLogPatchItem) })
    patchList: AuditLogPatchItem[] = [];

    @field({ decoder: DateDecoder })
    createdAt: Date;

    /**
     * `$t()` literals may not contain escapes (see escaped-keys.test.ts in i18n-uuid), so templates
     * use the `newline` variable for line breaks.
     */
    private get renderContext(): ReadonlyMap<string, any> {
        return new Map<string, any>(this.replacements).set('newline', '\n');
    }

    get renderableTitle() {
        try {
            return renderTemplate(getAuditLogTypeTitleTemplate(this.type), {
                type: 'text',
                context: this.renderContext,
                helpers,
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'shared.audit_log.title',
                logger,
                body: 'Invalid render template',
            });
            return ['Onbekende actie'];
        }
    }

    get renderableDescription() {
        const template = getAuditLogTypeDescriptionTemplate(this.type);

        if (!template) {
            return [];
        }
        try {
            return renderTemplate(template, {
                type: 'text',
                context: this.renderContext,
                helpers,
            });
        } catch (error) {
            void reportException({
                error,
                boundary: 'shared.audit_log.description',
                logger,
                body: 'Invalid render template',
            });
            return ['Onbekende actie'];
        }
    }

    get title() {
        return this.renderableTitle.map((v) => v.toString()).join('');
    }

    get icon() {
        return getAuditLogTypeIcon(this.type)[0];
    }

    get subIcon() {
        return getAuditLogTypeIcon(this.type)[1];
    }
}
