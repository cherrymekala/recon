---
id: decisions
title: Decision log
owner: Engineering
updated: 2026-11-20
rules:
  - id: migrations-expand-contract
    title: Database migrations are expand/contract
    when:
      actions: [db_migration]
    requires:
      - id: backward_compatible
        label: Migration is backward compatible with the currently deployed code
    verdict: warn
    questions:
      - Can the code that is running right now still work after this migration runs?
      - Which step is the "contract" step, and when will it ship?
  - id: no-new-saas
    title: New third-party services need a security review
    when:
      actions: [add_vendor]
    requires:
      - id: security_review
        label: Security review ticket approved
    verdict: warn
---
# Decision log

**D-014 (2026-11-20) — Database migrations are expand/contract.** Add new columns and
tables first, deploy code that uses them, remove old ones in a later release. Never in one
step.

**D-011 (2026-09-03) — New third-party services need a security review.** Anything that
receives customer data goes through a security review ticket first.

**D-009 (2026-06-12) — Friday releases need on-call sign-off.** Came out of the March
billing incident. See [How we release](releases).
