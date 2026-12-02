// Keep the local toolchain available to fake agents. Tests opt in to credentials explicitly.
export const testAgentEnvironment: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
};
