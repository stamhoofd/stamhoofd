import { Formatter } from '@stamhoofd/utility';
import {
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
 * record status, not two that have to be combined at every call site. Each outcome a reviewer can give keeps
 * its own value: a rejection for good is not a rejection for now, and an acceptance under conditions is not
 * an unconditional one, so neither is collapsed into the other.
 *
 * A member may act when the status is `NotRequired`, `Ok` or `ConditionallyAccepted`; the rest block. Ask it
 * that way round: "is it one of the three", never "is it `Required`", or a fifth blocking value would
 * silently start permitting the thing it was added to prevent.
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

    /** A reviewer refused the extract for good. */
    PermanentlyRejected = 'PermanentlyRejected',

    /** An extract was accepted, under conditions a reviewer wrote down. */
    ConditionallyAccepted = 'ConditionallyAccepted',

    /** An extract was accepted. */
    Ok = 'Ok',
}

/** How long a reviewer's decision stands before the member has to deliver again. */
export const JUDICIAL_RECORD_VALIDITY_YEARS = 3;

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

/**
 * The member's current judicial record, reduced to what decides their status.
 *
 * `identityMatches` is the comparison of the record's identity hash against the member's, already made by the
 * backend: this helper is told the answer rather than the hashes, so nothing here can derive one.
 */
export interface JudicialRecordCurrentRecord {
    reviewDecision: JudicialRecordReviewDecision;
    identityMatches: boolean;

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
     * Organizations can define their own responsibilities next to the platform ones, so both are checked.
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

        return [
            ...platform.config.responsibilities,
            ...(organization?.privateMeta?.responsibilities ?? []),
        ].some((responsibility) => responsibility.judicialRecordMinimumAge !== null);
    }

    static getStatusName(status: JudicialRecordStatus): string {
        switch (status) {
            case JudicialRecordStatus.Required:
                return $t(`Vereist`);
            case JudicialRecordStatus.NotRequired:
                return $t(`Niet vereist`);
            case JudicialRecordStatus.UnderReview:
                return $t(`Wordt beoordeeld`);
            case JudicialRecordStatus.TemporarilyRejected:
                return $t(`Tijdelijk afgekeurd`);
            case JudicialRecordStatus.PermanentlyRejected:
                return $t(`Definitief afgekeurd`);
            case JudicialRecordStatus.ConditionallyAccepted:
                return $t(`Goedgekeurd onder voorwaarden`);
            case JudicialRecordStatus.Ok:
                return $t(`In orde`);
        }
    }

    static getReviewedByName(reviewedBy: JudicialRecordReviewedBy): string {
        switch (reviewedBy) {
            case JudicialRecordReviewedBy.Automatic:
                return $t(`Automatisch`);
            case JudicialRecordReviewedBy.Organization:
                return $t(`Door de organisatie`);
            case JudicialRecordReviewedBy.Platform:
                return $t(`Door de koepel`);
        }
    }

    static getReviewDecisionName(status: JudicialRecordReviewDecision): string {
        switch (status) {
            case JudicialRecordReviewDecision.UnderReview:
                return $t(`Wordt beoordeeld`);
            case JudicialRecordReviewDecision.Ok:
                return $t(`Goedgekeurd`);
            case JudicialRecordReviewDecision.ConditionallyAccepted:
                return $t(`Goedgekeurd onder voorwaarden`);
            case JudicialRecordReviewDecision.TemporarilyRejected:
                return $t(`Tijdelijk afgekeurd`);
            case JudicialRecordReviewDecision.PermanentlyRejected:
                return $t(`Definitief afgekeurd`);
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

            case JudicialRecordReviewDecision.ConditionallyAccepted:
                return this.hasExpired(record.reviewedAt, atDate)
                    ? null
                    : JudicialRecordStatus.ConditionallyAccepted;

            case JudicialRecordReviewDecision.PermanentlyRejected:
                return this.hasExpired(record.reviewedAt, atDate)
                    ? null
                    : JudicialRecordStatus.PermanentlyRejected;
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
     * What the member's record says about them, for a status the record itself decided.
     *
     * The responsibilities explain why an extract is required, which says nothing about a delivery that was
     * already decided: a member who is approved would otherwise read the start date of their responsibility.
     */
    static getStoredDescription(
        status: JudicialRecordStatus,
        record: JudicialRecordCurrentRecord,
        firstName: string,
    ): string | null {
        const expiryDate = this.getExpiryDate(record.reviewedAt);
        const until = expiryDate === null ? null : Formatter.date(expiryDate, true);

        switch (status) {
            case JudicialRecordStatus.UnderReview:
                return $t(`Aangeleverd, nog niet beoordeeld.`);

            case JudicialRecordStatus.TemporarilyRejected:
                return $t(`{name} moet een nieuw uittreksel aanleveren.`, { name: firstName });

            case JudicialRecordStatus.Ok:
                return until === null ? null : $t(`Tot {date} in orde.`, { date: until });

            case JudicialRecordStatus.ConditionallyAccepted:
                return until === null
                    ? null
                    : $t(`Tot {date} goedgekeurd onder voorwaarden.`, { date: until });

            case JudicialRecordStatus.PermanentlyRejected:
                return until === null ? null : $t(`Tot {date} afgekeurd.`, { date: until });

            case JudicialRecordStatus.Required:
            case JudicialRecordStatus.NotRequired:
                return null;
        }
    }

    /**
     * Why the member has to deliver again even though they delivered before, or null when they don't.
     *
     * This is the half of `Required` that the responsibilities cannot explain: a record exists and was
     * decided, but `getStoredStatus` stopped accepting it. Without this the member reads the start date of
     * their responsibility, which says nothing about a renewal they did nothing to cause.
     */
    static getRenewalReason(
        record: JudicialRecordCurrentRecord | null,
        firstName: string,
        atDate: Date = new Date(),
    ): string | null {
        if (record === null || this.getStoredStatus(record, atDate) !== null) {
            return null;
        }

        // Checked in the same order as getStoredStatus, so one record never gives two different answers.
        if (!record.identityMatches) {
            return $t(
                `De naam of geboortedatum van {name} is gewijzigd na de goedkeuring, waardoor die niet meer geldt. Er is een nieuw uittreksel nodig.`,
                { name: firstName },
            );
        }

        const expiryDate = this.getExpiryDate(record.reviewedAt);

        if (expiryDate !== null) {
            // "Beoordeling" rather than "goedkeuring": an expired PermanentlyRejected lands here too, and
            // telling that member their approval expired would be plainly wrong.
            return $t(
                `De vorige beoordeling is verlopen op {date}. Er is een nieuw uittreksel nodig.`,
                { date: Formatter.date(expiryDate, true) },
            );
        }

        return null;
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
        return minimumAgeDate === null || minimumAgeDate <= atDate;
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

        if (status === JudicialRecordStatus.Required) {
            const renewalReason = this.getRenewalReason(record, firstName, atDate);

            if (renewalReason !== null) {
                return { status, description: renewalReason };
            }
        }

        if (stored !== null && record !== null) {
            const storedDescription = this.getStoredDescription(stored, record, firstName);

            if (storedDescription !== null) {
                return { status: stored, description: storedDescription };
            }
        }

        /** The earliest date an extract is required from, over the responsibilities the member holds on `atDate`. */
        let requiredFrom: Date | null = null;

        /** The minimum age that decides `requiredFrom`, null when the start of the responsibility decides it. */
        let requiredFromAge: number | null = null;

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

            if (requiredFrom === null || date < requiredFrom) {
                requiredFrom = date;
                requiredFromAge = reachesAgeLater ? responsibility.minimumAge : null;
            }
        }

        if (requiredFrom === null) {
            if (
                !responsibilities.some((responsibility) =>
                    this.holdsResponsibility(responsibility, atDate),
                )
            ) {
                return {
                    status,
                    description: $t(`{name} heeft geen functies.`, { name: firstName }),
                };
            }

            return {
                status,
                description: $t(
                    `Geen enkele functie van {name} vraagt een uittreksel uit het strafregister.`,
                    { name: firstName },
                ),
            };
        }

        const date = Formatter.date(requiredFrom, true);

        if (requiredFromAge !== null) {
            const ordinal = Formatter.ordinalNumber(requiredFromAge);

            return {
                status,
                description: requiresExtract
                    ? $t(`Nodig sinds {date}, {name}'s {ordinal} verjaardag.`, {
                          date,
                          ordinal,
                          name: firstName,
                      })
                    : $t(`Nodig vanaf {date}, {name}'s {ordinal} verjaardag.`, {
                          date,
                          ordinal,
                          name: firstName,
                      }),
            };
        }

        return {
            status,
            description: requiresExtract
                ? $t(`Nodig sinds {date}, toen {name} deze functie kreeg.`, {
                      date,
                      name: firstName,
                  })
                : $t(`Nodig vanaf {date}, toen {name} deze functie kreeg.`, {
                      date,
                      name: firstName,
                  }),
        };
    }
}
