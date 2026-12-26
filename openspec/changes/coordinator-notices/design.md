# Design

## What changed

The project keeps one keyed hash of the whole provider configuration. Next to it, it now keeps one keyed hash for each part: the agent, the command with its arguments, and each variable that counts. Comparing the two sets gives the changes. The single hash still decides whether a confirmation is needed, so nothing about the decision changes. A project without the parts gets them when its configuration is confirmed, or when it is found unchanged.

A change has a kind and, for a variable, its name: agent, command, service address, key or account, proxy, other setting. The kinds come from the lists in `agents/provider-environment.ts`; for agents without a list, from the name patterns there. It also says whether the variable is new, gone or different.

The server sends kinds and names, and the web app writes the sentence. Up to three changes are shown, then a count.

A closed or interrupted coordinator now reports the change also when no message waits. Otherwise the conversation would say that the next message starts it, and that message would be refused.

## When a quota error ends

The pinned Claude adapter reports the time at which the limit resets with a rate-limit failure (`rateLimit.resetsAt` in the error's data). The server keeps it when it is there and plausible: in the future and at most eight days ahead. If the failure says that the plan's limit still has room (`status` is `allowed` or `allowed_warning`), its reset time belongs to another limit and is dropped.

The pinned Codex adapter reports one too, as `resetsAt` in the error's data, when Codex refuses a turn because of the plan's usage limit and the adapter knows when the exhausted limit resets. Spend limits and used-up credits usually come without a time. The text of neither adapter is parsed.

- **With a time**, the server ends the error itself when the time has passed. The coordinator is then "not running", as after a restart, and queued Task work may start it as it does after a restart. Until then a restart keeps the notice.
- **Without a time**, the notice says since when it stands. A restart ends it, because nobody knows better. Time alone doesn't.

A message whose turn failed still doesn't start the coordinator by itself. It goes along when something else does.

## Agents whose check failed

The server already presumes that Claude Code and Codex support tools when their check is missing or failed (`agents/settings`, Coordinator capability). The settings page didn't follow, so it offered neither. It gets the same rule. Every other installed agent with a failed check goes to a group "Couldn't be checked (N)", with the reason and "Recheck".

## Alternatives

- **Showing old and new values.** Addresses can hold credentials, and the server doesn't keep the old value.
- **Asking the provider whether the quota is back.** Costs quota and needs a running agent.
- **Ending every quota error after five hours.** Wrong for weekly limits and for used-up credits.
