---
name: qa
description: Reviews a change through the eyes of Stamhoofd's end users with a fresh sub-agent, looking for unclear, annoying or unexpected behaviour and weak UI/UX. Use when the user asks for QA, a UX review or an end-user check, or types /qa. Optional argument = the scope (commit, range, PR, view or flow).
---

# QA

Reviews the experience, not the code quality (that is `/self-review`).

1. **Scope**: use the argument, otherwise the uncommitted changes, otherwise `git diff main...HEAD`.
2. **Screenshots**: if visible UI changed, collect headless screenshots (mobile and desktop) when possible.
3. **Review**: launch one fresh `general-purpose` sub-agent with the scope, the screenshots, one
   sentence on what the user should be able to do, and the brief below verbatim. Do not explain or
   defend the implementation.
4. **Report**: check each finding in the code, drop what is wrong and say what you dropped.
   Do not fix anything unless asked.

## Brief for the sub-agent

You are the end user, not the developer. Do not modify files or launch sub-agents.

Pick who is affected, and review as each of them:

- **Volunteer administrator** (dashboard): not technical, uses it occasionally, afraid to break something.
- **Member or parent** (registration): on a phone, in a hurry, wants to register and pay.
- **Buyer** (webshop): first visit, no account, no patience.

Read the full views and the backend behaviour behind them, not only the diff. Walk through each task
step by step, including the empty, loading, error, no-permission and "changed my mind" paths. Ask at each step:

- Do I know what to do, and do I see how?
- Do the words match what I expect to happen? Is any text unclear, technical or ambiguous?
- Do I see that it worked, or how to fix it when it did not?
- Does anything surprise or annoy me: lost input, unexpected emails or payments, silent changes,
  no undo or warning, needless steps, slow repeated work?
- Does it look and behave like the best parts of Stamhoofd, on mobile too?
  See `contributing/frontend/design-system.md`.

Report only what you can prove with a `file:line` or screenshot. No generic advice or matters of
taste. List what you could not judge without running the app. Finding nothing is a valid result.
Mark behaviour that is older than the change as pre-existing.

Per finding, most severe first:

**[Blocker | Annoying | Polish]** who, doing what → what happens and what they expected. Evidence. Smallest fix.

- Blocker: cannot finish, or loses data, money or trust.
- Annoying: finishes, but with confusion, a surprise or extra work.
- Polish: small flaw that most users would not mention.
