# Object Differ

This can calculate the difference between objects and return a list of changes in the object. This is used in the audit logs and partially accepted event notifications.

## Changing how an object is shown

A structure can add these methods. Do not use a censored property in `getDiffName()`, `getDiffValue()` or `getDiffPutName()`: their result is not censored.

A property that is added to `getDiffCensoredProperties()` later is only censored in new diffs. Audit logs that are already stored keep its values.

| Method                        | Use                                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getDiffName()`               | The name of the object in the key of a change, instead of its index or id                                                                            |
| `getDiffValue()`              | The old or new value of the object                                                                                                                   |
| `getDiffPutName()`            | The value when the object is added or removed, instead of `getDiffValue()`                                                                           |
| `getDiffCensoredProperties()` | Properties whose values are never in the diff. The diff only tells that they were added, changed or removed. Use this for secrets and sensitive data |
| `transformForDiff()`          | Replaces the object by another value before it is compared                                                                                           |
