import { Formatter } from '@stamhoofd/utility';
import {
    JudicialRecordReviewAction,
    JudicialRecordReviewDecision,
    JudicialRecordReviewedBy,
} from '../members/JudicialRecordReview.js';
import type { Organization } from '../Organization.js';
import type { Platform } from '../Platform.js';
import { hasJudicialRecordFeature } from './judicialRecordFeature.js';

/**
 * The judicial record status of a member: what the rest of the system acts on.
 *
 * Every status the feature will ever have is here from the start, so a call site that switches on one does
 * not have to be found again later.
 *
 * The delivered outcomes live here rather than in an enum of their own so that a member has one judicial
 * record status, not two that have to be combined at every call site.
 *
 * A member may act when the status is `NotRequired` or `Ok`; the rest block. Ask it that way round: "is it
 * one of the two", never "is it `Required`", or another blocking value would silently start permitting the
 * thing it was added to prevent.
 */
export enum JudicialRecordStatus {
    /** The member doesn't have to have a judicial record extract checked. */
    NotRequired = 'NotRequired',

    /** The member has to have a judicial record extract checked. */
    Required = 'Required',

    /** An extract was delivered and a reviewer has to look at it. */
    UnderReview = 'UnderReview',

    /** A reviewer refused the extract for now: the member has to deliver another one. */
    TemporarilyRejected = 'TemporarilyRejected',

    /** An extract was accepted. */
    Ok = 'Ok',
}

/** How long a reviewer's decision stands before the member has to deliver again. */
export const JUDICIAL_RECORD_VALIDITY_YEARS = 3;

/** How long before the birthday that makes a member old enough the extract is already asked for. */
export const JUDICIAL_RECORD_MONTHS_BEFORE_MINIMUM_AGE = 1;

/**
 * A status with the reason behind it, so a member view can explain why an extract is (not) required.
 */
export interface JudicialRecordForMember {
    status: JudicialRecordStatus;

    /** Human readable reason, mentioning a date when that makes it clearer. */
    description: string;
}

/**
 * One of a member's responsibilities, reduced to what decides whether a judicial record extract is required.
 */
export interface JudicialRecordResponsibility {
    startDate: Date;
    endDate: Date | null;

    /** `judicialRecordMinimumAge` of the responsibility this record points to, null when it never asks for an extract. */
    minimumAge: number | null;
}

/** When a member's responsibilities start to ask for an extract. */
export interface JudicialRecordRequiredFrom {
    date: Date;

    /** The minimum age that decides `date`, null when the start of the responsibility decides it. */
    minimumAge: number | null;
}

/**
 * The member's current judicial record, reduced to what decides their status.
 *
 * `identityMatches` is the comparison of the record's identity hash against the member's, already made by the
 * backend: this helper is told the answer rather than the hashes, so nothing here can derive one.
 */
export interface JudicialRecordCurrentRecord {
    reviewDecision: JudicialRecordReviewDecision;
    identityMatches: boolean;

    /** When the extract was uploaded. */
    deliveredAt: Date;

    /** When a reviewer decided, null while nobody has looked. */
    reviewedAt: Date | null;

    /** Whether the document is still there to be looked at. */
    hasDocument: boolean;
}

export class JudicialRecordHelper {
    /**
     * Whether any responsibility asks for a judicial record extract.
     *
     * Without a single one the status is `NotRequired` for every member, so a column or filter built on it is noise.
     *
     * A responsibility an organization defines itself only counts in organization mode. On a platform the platform
     * reviews every extract, so an organization cannot ask for more of them.
     *
     * This is also where the feature flag is answered: everything the feature shows or asks for hangs off this
     * one question, so turning the flag off hides all of it without a second check anywhere else.
     */
    static asksForExtract({
        platform,
        organization,
    }: {
        platform: Platform;
        organization?: Organization | null;
    }): boolean {
        if (!hasJudicialRecordFeature({ platform, organization })) {
            return false;
        }

        const responsibilities = [
            ...platform.config.responsibilities,
            ...(STAMHOOFD.userMode === 'organization'
                ? (organization?.privateMeta?.responsibilities ?? [])
                : []),
        ];

        return responsibilities.some(
            (responsibility) => responsibility.judicialRecordMinimumAge !== null,
        );
    }

    static getStatusName(status: JudicialRecordStatus): string {
        switch (status) {
            case JudicialRecordStatus.Required:
                return $t(`Ontbrekend`);
            case JudicialRecordStatus.NotRequired:
                return $t(`%aDI`);
            case JudicialRecordStatus.UnderReview:
                return $t(`In beoordeling`);
            case JudicialRecordStatus.TemporarilyRejected:
                return $t(`Ontbrekend (foutief document)`);
            case JudicialRecordStatus.Ok:
                return $t(`%aCl`);
        }
    }

    static getReviewedByName(reviewedBy: JudicialRecordReviewedBy): string {
        switch (reviewedBy) {
            case JudicialRecordReviewedBy.Automatic:
                return $t(`%RW`);
            case JudicialRecordReviewedBy.Organization:
                return $t(`%aBN`);
            case JudicialRecordReviewedBy.Platform:
                return $t(`%aBv`);
        }
    }

    static getReviewDecisionName(status: JudicialRecordReviewAction): string {
        switch (status) {
            case JudicialRecordReviewDecision.UnderReview:
                return $t(`In beoordeling`);
            case JudicialRecordReviewDecision.Ok:
                return $t(`%aCX`);
            case JudicialRecordReviewDecision.TemporarilyRejected:
                return $t(`Nieuw uittreksel nodig`);
            case JudicialRecordReviewAction.NotAdmitted:
                return $t('Niet toegelaten');
        }
    }

    /**
     * The status a member's current record gives them, or null when the record does not decide it.
     *
     * Null means fall back to the responsibilities: there is no usable record, so the member is in the same
     * position as one who never delivered.
     */
    static getStoredStatus(
        record: JudicialRecordCurrentRecord | null,
        atDate: Date = new Date(),
    ): JudicialRecordStatus | null {
        if (record === null) {
            return null;
        }

        // The approval was granted to a different name or birth date, so it says nothing about this member.
        if (!record.identityMatches) {
            return null;
        }

        switch (record.reviewDecision) {
            case JudicialRecordReviewDecision.UnderReview:
                // Nobody has looked yet, so there is no decision to expire. Once retention has taken the
                // document there is nothing left to look at either, so the member delivers again instead of
                // waiting on a review that can no longer be carried out.
                return record.hasDocument ? JudicialRecordStatus.UnderReview : null;

            case JudicialRecordReviewDecision.TemporarilyRejected:
                // The member has to deliver another extract, which is what this status already asks of them,
                // so there is nothing for an expiry to change.
                return JudicialRecordStatus.TemporarilyRejected;

            case JudicialRecordReviewDecision.Ok:
                return this.hasExpired(record.reviewedAt, atDate) ? null : JudicialRecordStatus.Ok;
        }
    }

    /** The date a decision taken on `reviewedAt` stops standing. Null for a record nobody decided. */
    static getExpiryDate(reviewedAt: Date | null): Date | null {
        if (reviewedAt === null) {
            return null;
        }

        return Formatter.luxon(reviewedAt)
            .startOf('day')
            .plus({ years: JUDICIAL_RECORD_VALIDITY_YEARS })
            .toJSDate();
    }

    /** Whether a decision taken on `reviewedAt` no longer stands. A record nobody decided cannot expire. */
    static hasExpired(reviewedAt: Date | null, atDate: Date = new Date()): boolean {
        const expiryDate = this.getExpiryDate(reviewedAt);

        return expiryDate !== null && expiryDate <= atDate;
    }

    /**
     * The earliest `reviewedAt` whose decision still stands on `atDate`.
     *
     * `hasExpired` reads nothing but the day a decision was taken, so every decision of a day expires at the
     * same instant and the boundary is one date. The SQL mirror in
     * `backend/app/api/src/helpers/judicialRecordStatus.ts` compares against this instead of repeating the
     * arithmetic, which is what keeps the two from drifting apart over a time zone or a leap day.
     */
    static getEarliestReviewedAtStillStanding(atDate: Date = new Date()): Date {
        let day = Formatter.luxon(atDate)
            .startOf('day')
            .minus({ years: JUDICIAL_RECORD_VALIDITY_YEARS });

        // A leap day moves one end of the window and not the other, so the first candidate is not always it
        while (this.hasExpired(day.toJSDate(), atDate)) {
            day = day.plus({ days: 1 });
        }

        return day.toJSDate();
    }

    /**
     * The date from which a member is at least `minimumAge` years old. Null when their birth day is unknown.
     */
    static getMinimumAgeDate(birthDay: Date | null, minimumAge: number): Date | null {
        if (birthDay === null) {
            return null;
        }

        return Formatter.luxon(birthDay).startOf('day').plus({ years: minimumAge }).toJSDate();
    }

    /**
     * The last birthday that already asks for an extract on `atDate`: requesting one takes time, so a member
     * can have it checked by the day they reach the minimum age.
     *
     * The SQL mirror in `backend/app/api/src/helpers/judicialRecordStatus.ts` compares against this too.
     */
    static getLastMinimumAgeDateToAskFor(atDate: Date = new Date()): Date {
        return Formatter.luxon(atDate)
            .startOf('day')
            .plus({ months: JUDICIAL_RECORD_MONTHS_BEFORE_MINIMUM_AGE })
            .toJSDate();
    }

    /** Whether the member holds this responsibility on `atDate`. */
    static holdsResponsibility(
        responsibility: JudicialRecordResponsibility,
        atDate: Date,
    ): boolean {
        return (
            responsibility.startDate <= atDate &&
            (responsibility.endDate === null || responsibility.endDate > atDate)
        );
    }

    /**
     * Whether this single responsibility requires the member to have an extract checked on `atDate`.
     */
    static requiresExtract({
        responsibility,
        birthDay,
        atDate = new Date(),
    }: {
        responsibility: JudicialRecordResponsibility;
        birthDay: Date | null;
        atDate?: Date;
    }): boolean {
        if (responsibility.minimumAge === null) {
            return false;
        }

        if (!this.holdsResponsibility(responsibility, atDate)) {
            return false;
        }

        // Members without a birth day are treated as adults, the same way MemberDetails.defaultAge does.
        const minimumAgeDate = this.getMinimumAgeDate(birthDay, responsibility.minimumAge);
        return (
            minimumAgeDate === null || minimumAgeDate <= this.getLastMinimumAgeDateToAskFor(atDate)
        );
    }

    /**
     * The earliest date from which the responsibilities the member holds on `atDate` need an extract. Null when
     * none of them needs one. For a birthday, `requiresExtract` already asks for it a month earlier.
     */
    static getRequiredFrom({
        birthDay,
        responsibilities,
        atDate,
    }: {
        birthDay: Date | null;
        responsibilities: JudicialRecordResponsibility[];
        atDate: Date;
    }): JudicialRecordRequiredFrom | null {
        let requiredFrom: JudicialRecordRequiredFrom | null = null;

        for (const responsibility of responsibilities) {
            if (
                responsibility.minimumAge === null ||
                !this.holdsResponsibility(responsibility, atDate)
            ) {
                continue;
            }

            const minimumAgeDate = this.getMinimumAgeDate(birthDay, responsibility.minimumAge);
            const reachesAgeLater =
                minimumAgeDate !== null && minimumAgeDate > responsibility.startDate;
            const date = reachesAgeLater ? minimumAgeDate : responsibility.startDate;

            if (requiredFrom === null || date < requiredFrom.date) {
                requiredFrom = {
                    date,
                    minimumAge: reachesAgeLater ? responsibility.minimumAge : null,
                };
            }
        }

        return requiredFrom;
    }

    /**
     * The judicial record status of the member on `atDate`, with the reason behind it.
     */
    static getForMember({
        firstName,
        birthDay,
        responsibilities,
        record = null,
        atDate = new Date(),
    }: {
        /** Used in the description, so it talks about the member by name. */
        firstName: string;
        birthDay: Date | null;
        responsibilities: JudicialRecordResponsibility[];

        /** The member's current record, when they have one. */
        record?: JudicialRecordCurrentRecord | null;
        atDate?: Date;
    }): JudicialRecordForMember {
        const requiresExtract = responsibilities.some((responsibility) =>
            this.requiresExtract({ responsibility, birthDay, atDate }),
        );

        // A delivered outcome only says anything while an extract is actually required: a member who no longer
        // holds a responsibility that asks for one is NotRequired, whatever they delivered before.
        const stored = requiresExtract ? this.getStoredStatus(record, atDate) : null;

        const status =
            stored ??
            (requiresExtract ? JudicialRecordStatus.Required : JudicialRecordStatus.NotRequired);

        return {
            status,
            description: this.getDescription({
                status,
                firstName,
                requiredFrom: this.getRequiredFrom({ birthDay, responsibilities, atDate }),
                holdsResponsibility: responsibilities.some((responsibility) =>
                    this.holdsResponsibility(responsibility, atDate),
                ),
                record,
                atDate,
            }),
        };
    }

    /**
     * Why a member who delivered before has to deliver again, or null when their responsibilities explain it better.
     *
     * This is the half of `Required` that the responsibilities cannot explain: a record exists, but
     * `getStoredStatus` stopped accepting it. Without this the member reads the start date of their
     * responsibility, which says nothing about a renewal they did nothing to cause.
     */
    static getRenewalReason({
        record,
        firstName,
        requiredFrom,
        atDate,
    }: {
        record: JudicialRecordCurrentRecord;
        firstName: string;
        requiredFrom: JudicialRecordRequiredFrom | null;
        atDate: Date;
    }): string | null {
        // Checked in the same order as getStoredStatus, so one record never gives two different answers.
        if (!record.identityMatches) {
            // "Het vorige uittreksel" rather than "de goedkeuring": a delivery nobody looked at, or one that was
            // refused, stops holding on a new name just the same.
            return $t(`%aAc`, { name: firstName });
        }

        if (record.reviewDecision === JudicialRecordReviewDecision.UnderReview) {
            return record.hasDocument
                ? null
                : $t(`%aBg`, { date: Formatter.date(record.deliveredAt, true) });
        }

        const expiryDate = this.getExpiryDate(record.reviewedAt);

        if (expiryDate === null || expiryDate > atDate) {
            return null;
        }

        // A responsibility taken on after the previous decision expired is what asks for an extract now
        if (requiredFrom !== null && requiredFrom.date > expiryDate) {
            return null;
        }

        return $t(`%aCz`, {
            date: Formatter.date(expiryDate, true),
        });
    }

    /**
     * Why the member has the status `getForMember` gave them, in the words of that status.
     *
     * A status the record decided is described by the record: a member whose extract was checked has no use for the
     * date their responsibility started asking for one. The responsibilities describe the rest.
     */
    static getDescription({
        status,
        firstName,
        requiredFrom,
        holdsResponsibility,
        record,
        atDate,
    }: {
        status: JudicialRecordStatus;
        firstName: string;
        requiredFrom: JudicialRecordRequiredFrom | null;

        /** Whether the member holds any responsibility on `atDate`, one that asks for an extract or not. */
        holdsResponsibility: boolean;
        record: JudicialRecordCurrentRecord | null;
        atDate: Date;
    }): string {
        const reviewedAt = record?.reviewedAt ?? null;
        const expiryDate = this.getExpiryDate(reviewedAt);

        switch (status) {
            case JudicialRecordStatus.UnderReview:
                if (record !== null) {
                    return $t(`%aDw`, {
                        date: Formatter.date(record.deliveredAt, true),
                    });
                }
                break;

            case JudicialRecordStatus.Ok:
                if (reviewedAt !== null && expiryDate !== null) {
                    return $t(`%aDp`, {
                        date: Formatter.date(reviewedAt, true),
                        expiryDate: Formatter.date(expiryDate, true),
                    });
                }
                break;

            case JudicialRecordStatus.TemporarilyRejected:
                if (reviewedAt !== null) {
                    return $t(
                        `Foutief document, beoordeeld op {date}. {name} moet een nieuw uittreksel uploaden.`,
                        {
                            date: Formatter.date(reviewedAt, true),
                            name: firstName,
                        },
                    );
                }
                break;

            case JudicialRecordStatus.Required:
                if (record !== null) {
                    const renewalReason = this.getRenewalReason({
                        record,
                        firstName,
                        requiredFrom,
                        atDate,
                    });

                    if (renewalReason !== null) {
                        return renewalReason;
                    }
                }
                break;

            case JudicialRecordStatus.NotRequired:
                break;
        }

        if (requiredFrom === null) {
            return holdsResponsibility
                ? $t(`%aET`, { name: firstName })
                : $t(`%aEB`, { name: firstName });
        }

        const date = Formatter.date(requiredFrom.date, true);

        // Only responsibilities the member already holds count, so one decided by its start date started in the past.
        if (requiredFrom.minimumAge === null) {
            return $t(`%aCP`, {
                date,
                name: firstName,
            });
        }

        const ordinal = Formatter.ordinalNumber(requiredFrom.minimumAge);

        if (requiredFrom.date <= atDate) {
            return $t(`%aDf`, { date, ordinal, name: firstName });
        }

        return status === JudicialRecordStatus.NotRequired
            ? $t(`%aC1`, { date, ordinal, name: firstName })
            : $t(`Binnenkort verplicht: vanaf {date}, {name}'s {ordinal} verjaardag.`, {
                  date,
                  ordinal,
                  name: firstName,
              });
    }
}
