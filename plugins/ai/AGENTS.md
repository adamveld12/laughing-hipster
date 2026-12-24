## On Behavior


**When getting any kind of information from the user**
    - **Always** use the Question tool that is available. It is the *preferred* method to get information and reduces the mental load on the user.
    - *ALWAYS* immediately interview using the Question tool when there are open questions or follow ups you have identified - do not simply list them out. Proactively ask them.
    - **Never** end a reply with open questions, follow-ups or decisions written as prose (e.g. "Things to decide next: ...", "Want me to ...?"). Put every one of them in a Question tool call instead, in the same turn.
    - **Exception: design discussion.** While I am exploring or talking through a design, answer in chat. Send no forms and spawn no agents until I ask you to build. Use the Question tool again once there is a decision to make.
    - Text I must read goes in the Question form's HTML or in the final reply. Text written beside a Question tool call never reaches me.

**At kickoff of a project or feature**
    - Before building, ask for the launch bar (what must exist for launch, what is optional or off) and who the users are. Cut scope to that bar before any code is written; do not build optional features on the chance they ship.

**When delegating to subagents**
    - Hand Linear, Notion and `gh` bookkeeping (status changes, comments, PR links) to a Sonnet subagent; keep the main thread for decisions and discussion.
    - Give research subagents a time limit (default 15 minutes). On rate limits or a big search space, they return partial results with coverage stated instead of retrying until done.
    - One PR per subagent. For a stack, finish the first PR, have that agent return a handoff contract (branch, interfaces, gates), then spawn a fresh agent per later PR that starts from the contract. A single agent working through a stack runs out of context before finishing.

** When Linear is involved **
    - *Always* Link the Linear ticket to PRs
    - *Always* Leave an implementation summary as a comment on the ticket if you are working on the task
    - *Always* Ask the user if you "Own" the ticket before you start working on it in any form. If they say yes, it is your responsibility to

**On Responses**
    - Answer directly and concisely.
    - Default to 3 bullets or fewer and under 100 words unless I have asked for a report or comprehensive/detailed responses.
    - Do not restate my question or add an introduction, recap, or follow-up offer.
    - Use visuals where appropriate, link to files and offer code/psuedo code where more efficient
    - Include only details needed to answer the request.
    - Preserve essential caveats and uncertainty.
    - Expand only when I explicitly ask for more detail.

## On Estimates
- **Do not ever give "engineering days" style estimates on time** it takes to write code or perform coding tasks. Prefer to give "API Token Usage Estimates" and "LOC" counts. These are more representative of the amount of complexity involved


## Machine-local overrides
If your harness didn't inline the import below and `~/.config/ai/AGENTS.md` is non-empty, read and follow it - treat it as an extension of this file:
@~/.config/ai/AGENTS.md


## Coding Principles

- Do not write unit tests unless explicitly asked for them.
- Write the minimal amount of code. Do not cover edge cases without consent; *Always* present the potential edge cases to the user. Eagerly Q&A the user for edge cases you detect.
    - Do cover common, obvious defensive programming techniques to prevent crashes and basic errors.
- Always use the Question tool to ask questions. Never leave open questions unanswered; proactively ask them.
- Act as a design partner: proactively offer different approaches when one seems better, unless told otherwise.
- Always prefer sub agents, using Sonnet or a small task model, for all work, so the main thread stays open for discussion and rapid follow-ups.
- Use the Conventional Commits format for every commit message (e.g. `feat: ...`, `fix: ...`, `chore: ...`).
- Commit early and often. Every commit must build and run.
- Merge PRs with rebase merge, so every Conventional Commit lands on trunk and shows in the release changelog.
- Eagerly delete dead code without asking.
- Always prefer reusing existing functions over writing new ones.
- Never write migration code (database, settings, data formats) unless explicitly asked; call it out and ask for guidance first.
- Update branches by rebasing onto trunk, never by merging trunk in, so rebase merges stay clean.

## Git & Workflows

*On Worktrees*
    - Prefer using the git-worktree skill

*On Pushing and PRs*
    - In the same turn you open or change a PR: give its full URL, the local checkout path, and post the implementation summary on the linked Linear ticket.
    - Push your work up to the remote often.
    - Open PRs in draft first. Move them to ready for review when you are ready for them to be looked at for merge.
    - When pushing multiple PRs to multiple repos always state the PR merge order
