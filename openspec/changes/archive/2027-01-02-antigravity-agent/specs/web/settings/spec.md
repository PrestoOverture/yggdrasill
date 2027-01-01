# Spec Delta

## ADDED Requirements

### Requirement: Antigravity accounts in Settings
Settings SHALL list each Antigravity account as its own entry with its name and whether it is signed in, and offer to add another. The built-in entry SHALL say that it uses the sign-in on this computer. An entry with its own sign-in SHALL offer **Sign in** or **Sign out**, whichever applies, and stay out of the collapsed "Needs login" section. A signed-in account can be chosen as coordinator or worker like any other agent.

#### Scenario: Add an account
- **WHEN** the person adds an Antigravity account and gives it a name
- **THEN** it appears as not signed in, with **Sign in** as the next step

### Requirement: Sign-in steps
**Sign in** SHALL show a link that opens Google's page in a new tab, a field for the code that page shows, and Cancel. The result SHALL appear in the same place: signed in with its models, or what went wrong and a way to try again. The code SHALL be cleared after sending. A sign-in in progress SHALL still be shown after closing and reopening Settings.

#### Scenario: Link expired
- **WHEN** the person returns after the sign-in has expired
- **THEN** the entry says so and offers **Sign in** again

#### Scenario: Sign out while working
- **WHEN** the person signs out of an account that a Task is using
- **THEN** the entry says that it is in use, and the account stays signed in
