import type { MemberDetails } from '@stamhoofd/structures';
import { ProfilePictureConsent } from '@stamhoofd/structures/members/ProfilePictureConsent.js';
import { Context } from '../helpers/Context.js';

/**
 * What other members see of a member. Only the member and the parents can agree to that: an administrator can only make a
 * member anonymous.
 */
export class MemberVisibilityService {
    /**
     * Call for a new member, before saving. The family is only asked later. A new member can be merged into an existing
     * one, so this never contains a choice, whoever creates it.
     */
    static validateNew(details: MemberDetails) {
        details.showInAttendances = null;
        details.profilePictureConsent = null;
    }

    /**
     * Call after an administrator changed the details, before saving.
     */
    static validateAdministratorChange(details: MemberDetails, previous: MemberDetails) {
        if (details.showInAttendances?.value !== false) {
            details.showInAttendances = previous.showInAttendances;
        }
        // Belongs to one picture, so it no longer counts if the administrator chose another one
        details.profilePictureConsent = previous.profilePictureConsent;
    }

    /**
     * Call after the member or a parent changed the details, before saving.
     */
    static validateFamilyChange(details: MemberDetails, previous: MemberDetails) {
        if (Context.isImpersonating) {
            this.validateAdministratorChange(details, previous);
            return;
        }

        const picture = details.profilePicture;
        if (
            picture &&
            picture.id !== previous.profilePicture?.id &&
            details.pictureConsent === null &&
            details.profilePictureConsent
        ) {
            // They chose this picture themselves, so their previous choice stays. Without one, we still ask it.
            details.profilePictureConsent = ProfilePictureConsent.create({
                pictureId: picture.id,
                value: details.profilePictureConsent.value,
            });
        }
    }
}
