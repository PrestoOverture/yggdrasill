// What `agy acp --login` prints and reads. Both the link and the answer are secrets.
const redirectUri = "https://antigravity.google/oauth-callback";
const signInPage = "https://accounts.google.com/o/oauth2/auth?";

export type SignInLink = { url: string; state: string };

/** The link on a line of agy's output. Undefined for other text, "refused" for a link we don't show. */
export function signInLink(line: string): SignInLink | "refused" | undefined {
  const text = line.trim();
  if (!/^https?:\/\/\S+$/i.test(text)) return;
  if (text.length > 4096 || !text.startsWith(signInPage) || !/^[\x21-\x7e]+$/.test(text)) return "refused";
  const url = URL.parse(text);
  const only = (name: string) => {
    const values = url?.searchParams.getAll(name);
    return values?.length === 1 ? values[0] : undefined;
  };
  const state = only("state");
  if (!url || url.hash || url.pathname !== "/o/oauth2/auth" || !state || !/^[\x21-\x7e]{1,512}$/.test(state) ||
      only("redirect_uri") !== redirectUri || only("response_type") !== "code") return "refused";
  return { url: text, state };
}

/** The line to give agy: a code, or the address of Google's page for this very sign-in. Undefined for anything else. */
export function signInAnswer(state: string, input: string): string | undefined {
  const value = input.trim();
  if (value.length > 4096 || !/^[\x21-\x7e]+$/.test(value)) return;
  if (/^[A-Za-z0-9/_.~-]{8,}$/.test(value)) return value;
  if (!value.startsWith(`${redirectUri}?`)) return;
  const url = URL.parse(value);
  const states = url?.searchParams.getAll("state");
  const codes = url?.searchParams.getAll("code");
  if (!url || url.hash || url.pathname !== "/oauth-callback" || states?.length !== 1 || states[0] !== state ||
      codes?.length !== 1 || !codes[0]) return;
  return value;
}
