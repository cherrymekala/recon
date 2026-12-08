---
id: releases
title: How we release
owner: Arjun (CTO)
updated: 2026-11-02
teams:
  billing: [Lena Fischer, Tomás Ruiz]
services:
  billing: [invoice, payment, stripe, subscription, refund]
  web: [frontend, website, dashboard]
rules:
  - id: friday-signoff
    title: Friday releases need on-call sign-off
    when:
      actions: [release, merge_to_main, deploy, hotfix]
      days: [fri]
    requires:
      - id: oncall_signoff
        label: Written sign-off from this week's on-call engineer in #releases
        signer: oncall
    verdict: hold
    forbid_advice:
      - "just merge"
      - "ci will deploy"
      - "merge (it )?(straight )?to main"
    insights:
      - id: quiet_weekend
        idea: Fewer people are around on a Friday evening and weekend, so a break is noticed late and fixed slowly.
      - id: pager_owns_risk
        idea: The on-call engineer is the one who gets paged, so they are the right person to decide whether the risk is worth it.
      - id: billing_trust
        idea: Billing mistakes cost customer trust, which is Northwind's first goal this year (the March incident broke invoices all weekend).
      - id: monday_is_fine
        idea: Waiting until Monday is a good outcome, not a failure; nothing shipped on a Friday is worth a broken weekend.
      - id: know_rollback
        idea: Know how you would roll back before you ship (deploy rollback takes about 4 minutes).
    questions:
      - Who is on call this week, and have they seen this change?
      - If this breaks at 7pm tonight, who notices first, and who fixes it?
      - What would you roll back to, and how long does that take?
      - Does this need to go out today, or can it wait until Monday morning?
  - id: billing-two-reviewers
    title: Billing changes need two reviewers
    when:
      actions: [release, merge_to_main, deploy, hotfix]
      services: [billing]
    requires:
      - id: two_reviews
        label: Two approving reviews, one from the billing team
        signer: team:billing
        min_people: 2
    verdict: hold
    insights:
      - id: billing_eyes
        idea: Someone who knows billing spots invoice-level consequences that a general reviewer misses.
    questions:
      - Who on the billing team has reviewed this?
      - Which invoices or customers would a mistake here touch?
  - id: december-freeze
    title: Change freeze 18 Dec to 2 Jan
    when:
      actions: [release, merge_to_main, deploy]
      date_from: "12-18"
      date_to: "01-02"
    requires:
      - id: cto_exception
        label: Freeze exception approved by Arjun
        signer: person:Arjun
    verdict: hold
    insights:
      - id: holiday_cover
        idea: Many people are away over the holidays, so an incident takes much longer to fix.
      - id: exception_owner
        idea: Exceptions go to Arjun because he carries the risk for every customer, not just one team.
    questions:
      - Who would be around to fix this on 26 December if it broke?
      - What does a customer lose if this waits until 4 January?
---
# How we release

Merging to `main` deploys to production. CI runs the tests and then ships; there is no
manual gate. That is why the rules below exist: **a merge to main is a release.**

## Every day
- Open a PR, get one approving review, make sure CI is green, merge.
- Post the PR link in `#releases` with one line on what changes for customers.
- Know how to roll back: `deploy rollback <service>` returns the previous build in about 4 minutes.

## Fridays
Friday releases need **written sign-off from whoever is on call** that week (see the
[on-call page](oncall)), posted in `#releases` before you merge. The on-call engineer is
the person who gets paged over the weekend, so they decide whether the risk is worth it.

If you can't get sign-off, the change waits until Monday. That is fine. Nothing we ship
on a Friday is worth a broken weekend.

> Why: in March a Friday afternoon deploy broke invoice generation and nobody noticed
> until Monday. Billing incidents cost us customer trust, which is our #1 goal this year.

## Billing
Anything that touches the `billing` service needs **two approving reviews, one from the
billing team** (Lena or Tomás).

## Change freeze
No releases from 18 December to 2 January, unless Arjun approves an exception.
