## MODIFIED Requirements

### Requirement: Home protection
The worker SHALL be denied file contents, writes and removal under .ssh, .aws, .gnupg, .config/gh, .kube, .netrc, .npmrc, .pypirc, .docker/config.json and .local/share/uv/credentials in the account and launch homes. It cannot write .zshrc, .bashrc, .profile, .zprofile, .gitconfig or Library/LaunchAgents. Protection includes canonical targets at launch. The worker policy does not block Keychain access generally.

#### Scenario: Credential alias
- **WHEN** a listed credential path points elsewhere at launch
- **THEN** reading its resolved contents is also denied

## ADDED Requirements

### Requirement: Python environment of a worker
A worker SHALL be able to install a project's locked Python packages in its checkout, with the cache in its scratch folder. The environment folder is never counted as a change or part of a candidate.

#### Scenario: Not ignored
- **WHEN** a worker runs `uv sync` in a project whose `.gitignore` doesn't name `.venv`
- **THEN** the count of changed files and the candidate don't contain it
