import type { AutoEncoderPatchType } from '@stamhoofd/common-encoding';
import { patchObject } from '@stamhoofd/common-encoding';
import { SimpleError } from '@stamhoofd/common-errors';
import type { AuditLog, Organization } from '@stamhoofd/models';
import { Image, Member, User } from '@stamhoofd/models';
import { UploadedFile } from '@stamhoofd/models/models/UploadedFile.js';
import type { MemberDetails, Platform } from '@stamhoofd/structures';
import { Image as ImageStruct } from '@stamhoofd/structures';
import {
    hasProfilePictureFeature,
    profilePictureSize,
} from '@stamhoofd/structures/helpers/profilePictureFeature.js';

import { Context } from '../helpers/Context.js';
import { FileSignService } from './FileSignService.js';
import { MemberVisibilityService } from './MemberVisibilityService.js';

/**
 * Profile pictures of members and accounts.
 *
 * A member and an account that are the same person (User.memberId) show the same picture. The account shows the picture
 * of the member (getForUser), and never stores a copy of it: an account can be linked to another member, or turn out to
 * belong to a parent. User.profilePicture only holds what the owner of the account uploaded themselves.
 *
 * An administrator decides which email addresses a member has, and so which account is linked. Linking alone therefore
 * never reveals the picture of an account: it only goes to the member when the owner of the account changes something.
 */
export class ProfilePictureService {
    static isEnabled(platform: Platform, organization?: Organization | null): boolean {
        return hasProfilePictureFeature({ platform, organization });
    }

    /**
     * The picture to store after a request changed `previous` into `next`. Never stores what the client sent: the picture
     * is read from our own database, and has to be a private, square image that the current user uploaded. Otherwise anyone could
     * attach a picture of someone else, or an image on another server that sees who opens it.
     */
    static async validateChange(
        previous: ImageStruct | null,
        next: ImageStruct | null,
    ): Promise<ImageStruct | null> {
        if (!next) {
            // Always possible to remove a picture, also when the feature is turned off
            return null;
        }

        if (previous && previous.id === next.id) {
            return previous;
        }

        if (!this.isEnabled(Context.auth.platform, Context.organization)) {
            throw new SimpleError({
                code: 'not_available',
                message: 'Profile pictures are not enabled',
                human: $t('%aKi'),
                field: 'profilePicture',
                statusCode: 400,
            });
        }

        const image = await Image.getByID(next.id);
        const upload = image ? await UploadedFile.getByID(image.source.id) : undefined;

        if (
            !image ||
            !upload ||
            !upload.isPrivate ||
            upload.userId !== Context.user?.id ||
            image.resolutions.length !== 1 ||
            image.resolutions.some(
                ({ file, width, height }) =>
                    !file.isPrivate || width !== height || width > profilePictureSize,
            )
        ) {
            throw new SimpleError({
                code: 'invalid_field',
                message: 'Invalid profile picture',
                human: $t('%aRZ'),
                field: 'profilePicture',
                statusCode: 400,
            });
        }

        return ImageStruct.create({
            id: image.id,
            source: image.source,
            resolutions: image.resolutions,
        });
    }

    /**
     * The picture of the account of the current session. Null for every other account, also while impersonating: the
     * picture of an account is only for its owner.
     * @param members the members of the user
     */
    static getForUser(
        user: User,
        members: { id: string; details: MemberDetails }[],
    ): ImageStruct | null {
        if (
            Context.isImpersonating ||
            Context.user?.id !== user.id ||
            !this.isEnabled(Context.auth.platform, Context.organization)
        ) {
            return null;
        }
        const member = members.find((m) => m.id === user.memberId);
        const picture = member?.details.profilePicture ?? user.profilePicture;
        this.cacheLonger(picture);
        return picture;
    }

    /**
     * The pictures of members in a list without the members themselves. Only of the members the user has access to.
     */
    static async getForMembers(memberIds: string[]): Promise<Map<string, ImageStruct>> {
        const pictures = new Map<string, ImageStruct>();
        if (
            memberIds.length === 0 ||
            !this.isEnabled(Context.auth.platform, Context.organization)
        ) {
            return pictures;
        }
        const members = await Member.getByIDs(...memberIds);
        const membersWithPicture = members.filter((m) => m.details.profilePicture);
        for (const member of await Member.loadRegistrationsAndUsers(membersWithPicture, true)) {
            const picture = member.details.profilePicture;
            if (picture && (await Context.auth.canAccessMember(member))) {
                this.cacheLonger(picture);
                pictures.set(member.id, picture);
            }
        }
        return pictures;
    }

    /**
     * Call for a picture in a response: browsers then keep it for a day, also while they are offline.
     */
    static cacheLonger(picture: ImageStruct | null) {
        for (const { file } of picture?.resolutions ?? []) {
            FileSignService.cacheLonger(file);
        }
    }

    /**
     * Call after a member got another picture and was saved, or was merged into this member. Without this, the old picture could return to the member from
     * the account that uploaded it (addFromUser).
     */
    static async onChangeMember(member: Member, previous: ImageStruct | null) {
        if (!previous || member.details.profilePicture?.id === previous.id) {
            return;
        }
        for (const user of await User.select().where('memberId', member.id).fetch()) {
            if (user.profilePicture?.id === previous.id) {
                user.profilePicture = null;
                await user.save();
            }
        }
    }

    /**
     * Sets the picture of an account and its member. Doesn't save the account.
     */
    static async setForUser(
        user: User,
        patch: AutoEncoderPatchType<ImageStruct> | ImageStruct | null,
    ) {
        // What the user sees now, see getForUser
        const current = user.memberId ? await Member.getByID(user.memberId) : undefined;
        const previous = current?.details.profilePicture ?? user.profilePicture;
        const next = await this.validateChange(
            previous,
            patchObject(previous, patch) as ImageStruct | null,
        );

        // Read right before saving: saving an older version would undo changes of other requests
        const member = user.memberId ? await Member.getByID(user.memberId) : undefined;
        if (member && member.details.profilePicture?.id !== next?.id) {
            const previousDetails = member.details.clone();
            member.details.profilePicture = next;
            MemberVisibilityService.validateFamilyChange(member.details, previousDetails);
            await member.save();
            await this.onChangeMember(member, previousDetails.profilePicture);
        }

        if (next?.id !== previous?.id) {
            user.profilePicture = next;
        }
    }

    /**
     * Gives a member without a picture the picture of its account. Only call this for changes the user makes themselves.
     */
    static async addFromUser(memberId: string, userId: string) {
        if (
            Context.isImpersonating ||
            !this.isEnabled(Context.auth.platform, Context.organization)
        ) {
            return;
        }
        const user = await User.getByID(userId);
        if (user?.memberId !== memberId || !user.profilePicture) {
            return;
        }

        // A family can share one email address: don't give the picture of one child to another
        const pictureId = user.profilePicture.id;
        const members = await Member.getMembersForUser(user);
        if (members.some((m) => m.details.profilePicture?.id === pictureId)) {
            return;
        }

        // Read right before saving: saving an older version would undo changes of other requests
        const member = await Member.getByID(memberId);
        if (!member || member.details.profilePicture) {
            return;
        }

        // They chose it for their account: the member portal still asks if other members can see it
        member.details.profilePicture = user.profilePicture;
        await member.save();
    }

    /**
     * Only logs that the picture changed: the log has no signed url, so it can't show the picture.
     */
    static hideInAuditLog(log: AuditLog) {
        for (const item of log.patchList) {
            if (item.key.toKey().endsWith('profilePicture')) {
                item.value = undefined;
                item.oldValue = undefined;
            }
        }
    }
}
