import { ObjectData } from '@stamhoofd/common-encoding';
import { SetupSteps } from './SetupSteps.js';
import { SetupStepType } from './SetupStepType.js';
import { Version } from './Version.js';

// Read from the field itself: the release rewrites `...NextVersion` into a fixed version and bumps ReleasedVersion
function getVersionBeforeResponsibilityPermissions() {
    const versions = SetupSteps.fields.filter((f) => f.property === 'steps').map((f) => f.version);
    return Math.max(...versions) - 1;
}

describe('SetupSteps', () => {
    function createSteps() {
        const setupSteps = SetupSteps.create({});
        setupSteps.update(SetupStepType.Groups, { finishedSteps: 0, totalSteps: 0 });
        setupSteps.update(SetupStepType.ResponsibilityPermissions, {
            finishedSteps: 0,
            totalSteps: 0,
        });
        return setupSteps;
    }

    function encodeAndDecode(version: number) {
        const encoded = createSteps().encode({ version });
        return SetupSteps.decode(new ObjectData(encoded, { version }));
    }

    test('Older clients do not receive the responsibility permissions step', () => {
        const decoded = encodeAndDecode(getVersionBeforeResponsibilityPermissions());
        expect([...decoded.steps.keys()]).toEqual([SetupStepType.Groups]);
    });

    test('Current clients receive every step', () => {
        const decoded = encodeAndDecode(Version);
        expect([...decoded.steps.keys()]).toEqual([
            SetupStepType.Groups,
            SetupStepType.ResponsibilityPermissions,
        ]);
    });
});
