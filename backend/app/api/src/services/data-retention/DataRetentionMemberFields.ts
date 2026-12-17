import { Address, DataRetentionMemberField, Gender, MemberDetails } from '@stamhoofd/structures';
import { Formatter } from '@stamhoofd/utility';

/**
 * Only the year of the birth date is kept, stored as 1 January of that year. The column, the age filters and the
 * statistics keep working this way. The year is read in Belgian time, like trackedAgeForYear.
 * Noon in UTC is the same day in every European timezone.
 */
export function keepBirthYear(birthDay: Date | null): Date | null {
    if (!birthDay) {
        return null;
    }
    const year = Formatter.luxon(birthDay).year;
    return new Date(Date.UTC(year, 0, 1, 12));
}

/**
 * Only the postal code and the country are kept: a postal code alone is ambiguous between countries.
 */
export function keepPostalCode(address: Address | null): Address | null {
    if (!address || !address.postalCode) {
        return null;
    }
    return Address.create({ postalCode: address.postalCode, country: address.country });
}

/**
 * The details of an anonymized member: only the birth year, the postal code and the tracking year (also only a year)
 * are kept, so the numbers stay right.
 */
export function getAnonymizedDetails(details: MemberDetails): MemberDetails {
    return MemberDetails.create({
        firstName: '',
        lastName: '',
        birthDay: keepBirthYear(details.birthDay),
        trackingYear: details.trackingYear,
        address: keepPostalCode(details.address),
    });
}

/**
 * Erases one built-in field of a member. The birth year and the postal code are kept, like when anonymizing.
 */
export function eraseMemberField(details: MemberDetails, field: DataRetentionMemberField) {
    switch (field) {
        case DataRetentionMemberField.FinancialSupport:
            details.requiresFinancialSupport = null;
            return;
        case DataRetentionMemberField.Gender:
            details.gender = Gender.Other;
            return;
        case DataRetentionMemberField.BirthDay:
            details.birthDay = keepBirthYear(details.birthDay);
            return;
        case DataRetentionMemberField.NationalRegisterNumber:
            details.nationalRegisterNumber = null;
            return;
        case DataRetentionMemberField.Parents:
            details.parents = [];
            return;
        case DataRetentionMemberField.Phone:
            details.phone = null;
            details.unverifiedPhones = [];
            return;
        case DataRetentionMemberField.EmailAddress:
            details.email = null;
            details.alternativeEmails = [];
            details.unverifiedEmails = [];
            return;
        case DataRetentionMemberField.Address:
            details.address = keepPostalCode(details.address);
            details.unverifiedAddresses = [];
            return;
        case DataRetentionMemberField.EmergencyContacts:
            details.emergencyContacts = [];
            return;
        case DataRetentionMemberField.UitpasNumber:
            details.uitpasNumberDetails = null;
            return;
    }
}

/**
 * Where changes to the field are in the patch list of the audit logs of the member: ModelLogger uses the path of the
 * changed property, and adds the item of a list to it (e.g. details.parents.<name of the parent>).
 */
export function getMemberFieldAuditLogKeys(field: DataRetentionMemberField): string[] {
    switch (field) {
        case DataRetentionMemberField.FinancialSupport:
            return ['details.requiresFinancialSupport'];
        case DataRetentionMemberField.Gender:
            return ['details.gender'];
        case DataRetentionMemberField.BirthDay:
            return ['details.birthDay'];
        case DataRetentionMemberField.NationalRegisterNumber:
            return ['details.nationalRegisterNumber'];
        case DataRetentionMemberField.Parents:
            return ['details.parents'];
        case DataRetentionMemberField.Phone:
            return ['details.phone', 'details.unverifiedPhones'];
        case DataRetentionMemberField.EmailAddress:
            return ['details.email', 'details.alternativeEmails', 'details.unverifiedEmails'];
        case DataRetentionMemberField.Address:
            return ['details.address', 'details.unverifiedAddresses'];
        case DataRetentionMemberField.EmergencyContacts:
            return ['details.emergencyContacts'];
        case DataRetentionMemberField.UitpasNumber:
            return ['details.uitpasNumberDetails'];
    }
}

/**
 * Whether erasing this field would change anything, so the plan does not count members without this data.
 */
export function hasMemberFieldData(
    details: MemberDetails,
    field: DataRetentionMemberField,
): boolean {
    switch (field) {
        case DataRetentionMemberField.FinancialSupport:
            return details.requiresFinancialSupport !== null;
        case DataRetentionMemberField.Gender:
            return details.gender !== Gender.Other;
        case DataRetentionMemberField.BirthDay:
            return (
                details.birthDay !== null &&
                keepBirthYear(details.birthDay)!.getTime() !== details.birthDay.getTime()
            );
        case DataRetentionMemberField.NationalRegisterNumber:
            return details.nationalRegisterNumber !== null;
        case DataRetentionMemberField.Parents:
            return details.parents.length > 0;
        case DataRetentionMemberField.Phone:
            return details.phone !== null || details.unverifiedPhones.length > 0;
        case DataRetentionMemberField.EmailAddress:
            return (
                details.email !== null ||
                details.alternativeEmails.length > 0 ||
                details.unverifiedEmails.length > 0
            );
        case DataRetentionMemberField.Address:
            return (
                (details.address !== null &&
                    !!(details.address.street || details.address.number || details.address.city)) ||
                details.unverifiedAddresses.length > 0
            );
        case DataRetentionMemberField.EmergencyContacts:
            return details.emergencyContacts.length > 0;
        case DataRetentionMemberField.UitpasNumber:
            return details.uitpasNumberDetails !== null;
    }
}
