import { usePlatformFamilyManager } from '#members/PlatformFamilyManager.ts';
import type { AutoEncoderPatchType, PatchableArrayAutoEncoder } from '@stamhoofd/common-encoding';
import { PatchableArray } from '@stamhoofd/common-encoding';
import type { MemberDetails, PlatformMember } from '@stamhoofd/structures';
import { MemberWithRegistrationsBlob } from '@stamhoofd/structures';

/** Saves a change of the details of one member immediately, without other changes that are not saved yet. */
export function usePatchMemberDetails() {
    const manager = usePlatformFamilyManager();

    return async (member: PlatformMember, details: AutoEncoderPatchType<MemberDetails>) => {
        const patch: PatchableArrayAutoEncoder<MemberWithRegistrationsBlob> = new PatchableArray();
        patch.addPatch(MemberWithRegistrationsBlob.patch({ id: member.id, details }));
        await manager.isolatedPatch([member], patch);
    };
}
