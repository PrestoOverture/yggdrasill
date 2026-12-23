# browser-access Specification

## Purpose

Keeps the local server reachable only by its owner: which addresses and origins may talk to it, how a browser is paired, and how browser sessions last and end.

## Requirements

### Requirement: Loopback only
The server SHALL listen on 127.0.0.1 only.

#### Scenario: Request from another machine
- **WHEN** another machine on the network connects to the server's port
- **THEN** the connection is not accepted

### Requirement: Origin check
The server SHALL check the Origin header before anything else, including pairing and WebSocket upgrades. It SHALL accept a missing header, its own origin and the `localhost` form of its own origin on the same port. In dev mode it SHALL also accept the Vite dev server on port 5173.

#### Scenario: Foreign origin
- **WHEN** a page from another origin sends a request, even with a valid session cookie
- **THEN** the server answers 403

#### Scenario: Opened as localhost
- **WHEN** the browser opened the app as `localhost` on the server's port
- **THEN** its requests pass the Origin check

### Requirement: Sign-in required
Apart from the app's own page and the pairing exchange, the server SHALL require a valid browser session cookie or the bearer token of the current launch for API requests and WebSocket upgrades. Reading the current browser session and signing out SHALL require the cookie. Agent tools use their own credential.

#### Scenario: No credentials
- **WHEN** an API request carries neither a session cookie nor a bearer token
- **THEN** the server answers 401

#### Scenario: Token from an earlier launch
- **WHEN** a client uses a bearer token from before the server restarted
- **THEN** the server answers 401

### Requirement: Pairing link at startup
The server SHALL print one pairing link to the terminal at each start. The link SHALL work once, and only during that launch.

#### Scenario: First use
- **WHEN** the person opens the printed link in a browser
- **THEN** the browser is signed in and lands on the app

#### Scenario: Second use
- **WHEN** the same link is opened again
- **THEN** sign-in fails and the page says the link has already been used

#### Scenario: Link from before a restart
- **WHEN** an unused link is opened after the server restarted
- **THEN** sign-in fails

### Requirement: Pairing another browser
A signed-in person SHALL be able to create an extra pairing link. It SHALL work once and expire after five minutes or at restart, whichever comes first.

#### Scenario: Expired link
- **WHEN** the link is opened more than five minutes after it was created
- **THEN** sign-in fails and the page says the link has expired

### Requirement: Pairing secret leaves the address bar
The app SHALL read the pairing secret from the URL fragment and remove it from the address bar and browser history before sending it.

#### Scenario: After opening a pairing link
- **WHEN** the pairing page loads
- **THEN** the address bar and the history entry no longer contain the secret

### Requirement: Failed pairing slows down
After repeated failed pairing attempts the server SHALL refuse further attempts for a growing delay and say how long to wait. A successful pairing SHALL reset the delay.

#### Scenario: Third failure in a row
- **WHEN** a third attempt in a row fails and another follows at once
- **THEN** the server answers 429 with a Retry-After header, even if that attempt's link is valid

### Requirement: Browser sessions last while used
A browser session SHALL last 30 days from its last use, over HTTP or WebSocket, and SHALL survive a server restart. An expired session SHALL NOT be renewed.

#### Scenario: Restart
- **WHEN** the server restarts and a paired browser reloads the app
- **THEN** the browser is still signed in

#### Scenario: Unused for 30 days
- **WHEN** a browser returns more than 30 days after its last use
- **THEN** it is signed out and needs a new pairing link

### Requirement: Ending a session
The person SHALL be able to list the paired browsers, sign out, and revoke any of them. Ending a session SHALL close its open live connections at once.

#### Scenario: Revoke another browser
- **WHEN** the person revokes another browser in Settings
- **THEN** that browser's live connection closes and its next request gets 401

### Requirement: Secrets are stored as hashes
The server SHALL store pairing secrets and browser session tokens only as hashes. The session cookie SHALL NOT be readable by page scripts.

#### Scenario: Reading the database
- **WHEN** someone reads the server's database file
- **THEN** it holds no pairing secret or session token that could be used to sign in

### Requirement: Separate data folders keep separate sessions
Servers that use different data folders SHALL NOT overwrite each other's browser sessions.

#### Scenario: Two servers on one machine
- **WHEN** one browser signs in to two servers with different data folders
- **THEN** it stays signed in to both
