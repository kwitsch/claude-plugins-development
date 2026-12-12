# github-issue-system

Works through your GitHub bug and enhancement issues in background sessions, reviews every pull request and merges the approved ones. Run it from one interactive Claude Code session per repository.

## Requirements

- `gh` installed and authenticated (`gh auth status`) for the repository of the session's working directory.
- The `taskflow` and `jev-api` plugins (Claude Code does not load this plugin without them).
- The `claude` CLI (background sessions, the fallback reviewer) and, optionally, the GitHub Copilot CLI (`copilot`) on `PATH`: Copilot reviews while it works; when it is not installed, fails or reports a usage limit the reviewer is `claude -p` (Copilot is tried again after a pause).

## Use

- `/github-issue-system:issues on` starts the loop in this session (refused in `claude -p` and background sessions, and refused when the model calls the tool without you having typed the command). A pane `GitHub issues` opens beside the conversation.
- `/github-issue-system:issues status` lists the tickets.
- `/github-issue-system:issues off` stops the loop and closes the pane. Running background sessions and reviews finish on their own; a later `on` picks them up.

Run it in one session per repository. If two sessions do dispatch the same issue, the earlier claim wins and the later session removes its own background session.

## What it does every minute

1. Reads your open issues labelled `bug` or `enhancement` (issues by other authors, labelled `help wanted`, or with an open pull request that closes them are skipped). Bugs come first, then the oldest.
2. Keeps at most two issues in progress. Each new one gets a background session (`claude --worktree gis-<N>-<time> --bg`) that runs `/taskflow:build-task --headless` on a branch `fix/issue-<N>-<slug>-<time>` (bugs) or `feat/issue-<N>-<slug>-<time>`, and a claim comment on the issue.
3. Reviews every new head commit of that branch's pull request with an independent reviewer. jev-api rates each `major`/`minor` finding blocking or minor (blocking when jev-api is not reachable); `blocker` findings always block.
4. Publishes the result as the commit status `github-issue-system/review` (success or failure) and a pull request review comment whose first line is a marker for the reviewed commit.
5. Sends blocking findings, failed checks and merge conflicts to the issue's background session, which fixes them on the same branch; the new push is reviewed again.
6. Merges (`gh pr merge --merge --match-head-commit`) only when the pull request is open, not a draft, mergeable, has no running or failed checks, no change request from a person, and the plugin's approval and success status are on its current head. Right after the merge it removes the background session and its worktree (`claude stop`, `claude rm`) and closes the issue.

## Markers (GitHub is the source of truth)

- `<!-- github-issue-system:claimed session=<id> name=<name> branch=<branch> -->` on the issue: the issue is in progress.
- `<!-- github-issue-system:stuck -->` on the issue, with the reason: the plugin stopped (no pull request 15 minutes after the session ended or finished its turn, two hours with an idle session and no pull request, three review rounds without approval, no progress for two hours counted from when the loop first saw the head, a diff too large for the reviewer, a reviewer that gave no usable answer twice, or a review that could not be published five times; a reviewer that crashed or hit a usage limit is no failure: it is retried later and, for Copilot, replaced by `claude -p`). Delete this comment and every claim comment of the plugin to retry the issue.
- `<!-- github-issue-system:review head=<sha> verdict=approved|findings -->` in the plugin's pull request review.

Only markers posted by your `gh` account count, and only when they head the comment (a quoted marker is ignored). When two loops claim one issue, the earliest claim wins.

## Approval

The plugin's approval is the `github-issue-system/review` status plus its review comment, not a native GitHub approval (GitHub refuses approvals from the pull request's author). A branch protection rule that requires approving reviews will refuse the merge; the ticket then shows `needs attention`. A person's change request blocks the merge until it is dismissed or approved.

## Pane

The header shows the repository, whether the loop is on, the time of the last tick and the tool state: `gh: available | unavailable (reason)`, `copilot: available | usage limit until HH:MM | failing until HH:MM | retrying | not installed` and `reviewer: copilot | claude`, the reviewer a review would use now. The `status` answer starts with the same line.

Then one line per ticket: a link to the issue, its priority (`high`, `normal`, `low`; `*` marks the rule value used when jev-api did not answer: `high` for bugs, `normal` for enhancements), its phase, a link to the pull request and a detail. Click a link (ctrl/cmd-click in a fullscreen terminal) to open it.
