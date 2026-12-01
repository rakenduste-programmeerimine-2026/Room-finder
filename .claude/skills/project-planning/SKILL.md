---
name: project-planning
description: Plan milestones and maintain GitHub issues, the backlog, timeline board and Kanban board. Use when planning work, creating or ordering issues, or recording an external dependency or placeholder.
---

# Project planning

Maintain these structures in GitHub:

- Project backlog
- Timeline board
- Kanban board
- Milestones
- Releases

Use one GitHub Project with backlog, timeline and Kanban views, so all three share the same items and stay synchronized.

## Planning work

1. Plan milestones in advance, and organize work into logical, achievable stages.
2. Create an issue for every significant development task. Check `gh issue list` first, so no duplicates are created.
3. Order issues logically, taking dependencies, architectural requirements and the three roles (Team scope in `CLAUDE.md`) into account.
4. Assign each issue to a milestone and add it to the GitHub Project.
5. When an issue changes state, update its status so every view stays correct.

An issue description holds the requirements for its unit of work, and the sections "Decisions" and "Unconfirmed decisions" (Standing rules 1 and 10 in `CLAUDE.md`).

Useful commands:

```bash
gh issue list --state all --search "<keywords>"
gh issue create --title "<title>" --body "<body>" --milestone "<milestone>" --label "<label>"
gh project item-add <project-number> --owner <owner> --url <issue-url>
gh project item-list <project-number> --owner <owner>
```

## Keep the board in sync

The project is GitHub Project 12 of `rakenduste-programmeerimine-2026` (fields `Status`: Backlog, Ready, In progress, In review, Done; `Role`: Database, Quality, Backend, Frontend). Its built-in workflows only add items to Backlog, mark closed items Done and react to merged Pull Requests; everything else is manual (#59).

| When | Do |
|---|---|
| An issue is created | Add it to the project, give it a milestone, set `Role` from its `role:` label (leave it empty for a shared issue). |
| Work starts on it (its branch is created) | Set its `Status` to In progress. |
| Its Pull Request is opened | Add the Pull Request to the project with `Role`, and set both the issue and the Pull Request to In review. A Pull Request that only `Refs` its issue leaves the issue In progress. |
| Code uses a dummy value for it | Label the issue `placeholder` (and `external-dependency` for anything outside this repository). |
| Its decision is recorded and nothing is left to do | Close it with a comment pointing to the decision. |
| Merged or closed | Check that it moved to Done. |

Status and Role are set by item id; look the ids up rather than hard-coding them:

```bash
O=rakenduste-programmeerimine-2026
PROJECT=$(gh project view 12 --owner $O --format json --jq .id)
STATUS=$(gh project field-list 12 --owner $O --format json --jq '.fields[]|select(.name=="Status")|.id')
IN_PROGRESS=$(gh project field-list 12 --owner $O --format json --jq '.fields[]|select(.name=="Status")|.options[]|select(.name=="In progress")|.id')
ITEM=$(gh project item-list 12 --owner $O --limit 200 --format json --jq '.items[]|select(.content.number==<n>)|.id')
gh project item-edit --project-id $PROJECT --id $ITEM --field-id $STATUS --single-select-option-id $IN_PROGRESS
```

A newly added item may take a few seconds to appear in `item-list`.

Check for drift before reporting a planning task as done: every open issue is on the board with a milestone; no item is in Backlog while its branch has commits; every open Pull Request is on the board; and no closed issue is outside Done.

```bash
gh project item-list 12 --owner rakenduste-programmeerimine-2026 --limit 200 --format json \
  --jq '.items[]|"\(.content.number)\t\(.content.type)\t\(.status)\t\(.role // "-")\t\(.milestone.title // "NO MILESTONE")"'
```

## External work and placeholders

If a task needs something created, configured or connected outside this project, such as the Vercel project, the hosted Supabase project or access to ASIO:

1. Create an issue with the `external-dependency` label that says exactly what is needed and where.
2. Add it to the milestone and GitHub Project.
3. If the code uses a dummy value meanwhile, also apply the `placeholder` label and mark the code with `PLACEHOLDER(#issue)`.

Never silently leave an integration or dependency unfinished or undocumented.
