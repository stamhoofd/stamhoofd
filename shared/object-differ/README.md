# Object Differ

Use `@stamhoofd/object-differ` to describe what changed between two values. The audit log uses these descriptions to show what someone edited. The event notification view uses them to show which answers have changed since they were accepted.

## What changed when a member was edited?

```ts
import { ObjectDiffer } from '@stamhoofd/object-differ';
import { MemberDetails } from '@stamhoofd/structures';

const member = MemberDetails.create({ firstName: 'Simon', lastName: 'Tester' });
const patch = member.patch({ lastName: 'Test' });
const changes = ObjectDiffer.diff(member, patch);
```

`changes` contains one `AuditLogPatchItem`. Its type is `Changed`, its key identifies `lastName`, and its old and new values describe the strings `Tester` and `Test`. The patch leaves out `firstName`, so there is no entry for it.
