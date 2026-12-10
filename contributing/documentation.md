# Writing code documentation

## What should I put in a library README?

Give every library a `README.md` in its package directory. Start by explaining what someone would use the library for. If two libraries solve similar problems, explain when to choose this one.

Show one ordinary task from start to finish. Import from the public package, use realistic inputs, and explain what the caller gets back or what changes as a result. Include setup only if the example needs it. The [Object Differ README](../shared/object-differ/README.md), for example, shows how to compare a member with a patch and explains why only one field appears in the result.

## What should I put in TSDoc?

Write the details someone needs while using a declaration in their editor. Start with a complete sentence that says what the caller can expect. Explain behavior the type cannot express: for example, whether leaving out a field keeps its old value, or whether a promise resolves when work is queued or when it finishes. Use `@param`, `@returns`, or `@throws` when a particular input, result, or failure needs explanation.

Use the same care for internal code when the next person changing it needs to understand a decision. Prefer two clear sentences to one compressed phrase. For example, “Uses type information for better change handling” leaves the reader guessing what “better” means. Write: “Compares the values using the field’s decoder. If the decoder has no comparison rule, compares the values directly.” If a comment only repeats the declaration’s name or type, leave it out.

## When does a topic need a contributing guide?

Write a guide when someone needs to make a decision or follow a workflow across libraries. In the [observability guide](observability.md), “Heartbeats: did scheduled work finish on time?” shows where to send a success heartbeat and explains what the monitor should see if a backup fails. Use a question a contributor actually faces, show what to do, and explain why the choice matters.

Keep each detail where someone would look for it. Link from a contributing guide to the library README for setup, or to a declaration for the exact behavior of a method. When changing the code, check the examples against its tests and callers and update the documentation that describes the changed behavior.
