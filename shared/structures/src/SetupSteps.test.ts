import { ObjectData } from '@stamhoofd/common-encoding';
import { SetupSteps } from './SetupSteps.js';
import { SetupStepType } from './SetupStepType.js';
import { Version } from './Version.js';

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
        const decoded = encodeAndDecode(Version - 1);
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
