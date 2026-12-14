# Object Differ

Use `ObjectDiffer.diff` to describe changes for audit logs or event notifications.
It returns `AuditLogPatchItem` entries with display keys and formatted values.
The caller chooses which fields to expose and renders the entries. Keep the
original data if you need to undo an edit: display values can lose information.

## Compare a member before and after an edit

With `@stamhoofd/structures` available, pass the decoded member details and the
result of applying an edit:

```ts
import { ObjectDiffer } from '@stamhoofd/object-differ';
import { MemberDetails } from '@stamhoofd/structures';

const before = MemberDetails.create({ firstName: 'Simon', lastName: 'Tester' });
const after = before.patch({ lastName: 'Test' });

for (const item of ObjectDiffer.diff(before, after)) {
    console.log(item.key.value, item.oldValue?.value, item.value?.value);
}
// lastName Tester Test
```

See `Changing a string field` in [ObjectDiffer.test.ts](src/ObjectDiffer.test.ts)
for the complete `Changed` entry.

## Omitted fields and removals

An omitted object field means “leave it alone”. For example,
`ObjectDiffer.diff({ lastName: 'Tester' }, {})` returns `[]`. Pass
`{ lastName: null }` instead to report a removal. Arrays work differently:
pass the complete new list, since missing items count as removals. Use unique,
non-empty string or non-zero numeric IDs to match edited items across lists.

## How it works

[index.ts](src/index.ts) exposes the public API. In [ObjectDiffer.ts](src/ObjectDiffer.ts),
`ObjectDiffer.diff` uses decoder metadata when available; otherwise `diffUnknown`
applies `transformValueForDiff` to both inputs before comparing them. In the example,
`diffObject` visits the updated member's enumerable fields, skipping `id`.
`diffField` finds no special decoder handling for strings, so `diffUnknown`
compares the display values from `getDiffValue`. The first names match; the last
names produce one `Changed` entry. An omitted field never reaches this comparison,
while an explicit `null` takes the removal branch.

To change omission handling, start with the key loop in `diffObject` and the
`Only explicit removals are reported for plain object fields` test. Run
`stam test object-differ` from the repository root.
