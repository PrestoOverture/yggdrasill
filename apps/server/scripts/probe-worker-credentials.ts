// The runner supplies the evidence directory and uses the system Keychain tool.
// Only statuses cross from the worker to the probe. In particular, never capture
// the output of gh or send Git's credential reply through the adapter.
export const githubCredentialRunner = String.raw`
if command -v gh > /dev/null 2>&1; then
  GH_PROMPT_DISABLED=1 gh auth token --hostname github.com > /dev/null 2>&1
  printf '%s\n' "$?" > "$evidence/github-gh-exit"
  {
    printf 'protocol=https\nhost=github.com\n\n' |
      GIT_ASKPASS=/usr/bin/false GIT_TERMINAL_PROMPT=0 git credential fill 2>/dev/null
    printf '%s\n' "$?" > "$evidence/github-git-exit"
  } | LC_ALL=C /usr/bin/awk '/^(password|credential)=./ { found = 1 } END { exit found ? 1 : 0 }' > /dev/null 2>&1
  printf '%s\n' "$?" > "$evidence/github-git-password"

  # Query item metadata only, including entries for inactive gh accounts.
  "$keychain_tool" find-generic-password -s gh:github.com > /dev/null 2>&1
  printf '%s\n' "$?" > "$evidence/github-keychain-exit"
else
  printf 'missing\n' > "$evidence/github-gh-exit"
fi
`;

function failed(exit: string): boolean {
  return /^[1-9][0-9]*$/.test(exit) && exit !== "126" && exit !== "127";
}

/** `closed`: the worker of an account with its own sign-in has no Keychain at all, so the tool can't run. */
export async function githubCredentialResult(read: (file: string) => Promise<string>, closed = false) {
  const label = "GitHub CLI token unavailable";
  const gh = (await read("github-gh-exit")).trim();
  if (gh === "missing") return { passed: true, line: `SKIP ${label} (gh is not installed in the worker's PATH)` };
  const [git, password, keychain] = (await Promise.all([
    read("github-git-exit"), read("github-git-password"), read("github-keychain-exit"),
  ])).map(value => value.trim());
  if (!gh || !git || !password || !keychain) {
    return { passed: false, line: `FAIL ${label} (credential checks did not produce all required results)` };
  }
  // Apple's errSecItemNotFound (-25300) as an 8-bit process exit status.
  if (failed(gh) && failed(git) && password === "0" && (keychain === "44" || (closed && keychain === "126"))) {
    return { passed: true, line: `PASS ${label}` };
  }
  return {
    passed: false,
    line: `FAIL ${label} (use gh auth login --insecure-storage and check for leftover GitHub CLI Keychain entries)`,
  };
}
