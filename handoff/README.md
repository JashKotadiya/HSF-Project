# HSF workstation handoff

This branch starts from GitHub's main branch. Password reset, magic links, and the current client guide are part of that history. Google and Microsoft authentication can be checked out separately from [draft PR #157](https://github.com/JashKotadiya/HSF-Project/pull/157).

## Files transferred

- [Older client guide PDF](../output/pdf/hsf-website-guide.pdf). The [current client guide](../docs/client-website-guide.md) covers newer changes.
- The dependency drafts below are archived as patches. Use the current [setup instructions](../README.md) for everyday development.

| Draft | Original base commit | What it contains |
| --- | --- | --- |
| [backend-requirements.patch](local-drafts/backend-requirements.patch) | `9a9f6a681a858310e3d82466eba1990c97a1279f` | Frozen package list from the old backend virtual environment. |
| [frontend-dependency-draft-later.patch](local-drafts/frontend-dependency-draft-later.patch) | `dd54550d754482a66aa3cd8b6a764b037d7beca2` | Later draft of frontend package and lockfile changes. |
| [frontend-dependency-draft-earlier.patch](local-drafts/frontend-dependency-draft-earlier.patch) | `98c887da0ecade876f46e84c128862ea19e646e2` | Earlier draft of frontend package and lockfile changes. |

For an exact copy of one of the old drafts, create a scratch worktree at its original base and apply the patch there.

The working environment files are local to each computer. Set up the frontend and backend environment variables on the new computer using the README and your team's approved source for credentials.
