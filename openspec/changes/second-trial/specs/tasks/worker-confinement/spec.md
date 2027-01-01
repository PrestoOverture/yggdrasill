# Spec Delta

## ADDED Requirements

### Requirement: Other checkouts
A Task worker and a confined check SHALL NOT change or read any checkout that the server made except their own: every one in the checkout folder, of any project and also made after their launch, and the earlier ones of their project. They can list the folders above their own. A coordinator SHALL NOT change a checkout in the checkout folder.

#### Scenario: Another project's checkout
- **WHEN** a worker reads or writes a file in another project's checkout
- **THEN** the system denies it
