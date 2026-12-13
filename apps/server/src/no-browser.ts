// Gemini and Qwen read NO_BROWSER. Other tools delegate URL opening to BROWSER.
// Apply these last so a profile or the parent shell cannot opt back into login.
export const noBrowserEnv = {
  NO_BROWSER: "true",
  BROWSER: process.platform === "win32" ? "none" : "/usr/bin/false",
};
