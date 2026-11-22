export const draftBoardPrompt = `Read this repository and draft a board of 5–12 features. Organize it by user-visible behaviour: what users can do and what outcomes they see. Do not use modules, directories, or implementation components as features.

Use only the MCP board tools to write the draft. Use upsert_feature to describe each feature's behaviours and concrete samples, set_mapping to associate it with the relevant repository paths, and bind_sample to link samples to existing tests where they cover the behaviour. Use the repository-relative test file and full test name. Leave samples without a matching test unbound.

Use the current board revision as expectedRev and carry forward the revision returned by each write. Keep new behaviours and samples as inferences or hypotheses. Leave confirmation to the human reviewer.`;
