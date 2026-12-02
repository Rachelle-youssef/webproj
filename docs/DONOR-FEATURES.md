# Donor milestones and eligibility pre-check

Open **My account** as a donor to see the currently earned badge. Screening appears only when offering blood or accepting an invitation.

## Milestones

| Level | Completed blood donations |
| --- | --- |
| First Drop | 1 |
| Life Saver | 5 |
| Hero | 10 or more |

Only the highest currently earned badge appears beside the donor name. Locked badges, lower earned levels and future progress are not shown. A new account has no badge.

The profile reads `GET /blood-donations?status=completed&limit=1` and uses `meta.total`, so it counts every completed row across all pages. The existing backend limits donors to their own records. Invited, pending, accepted, declined and cancelled offers do not count. Medicine donations are separate. No badge table or migration is required; badges are derived from saved collection history each time the profile loads and on live updates.

## Required pre-check

Every new blood offer (including a reoffer) and every invitation acceptance must include fresh screening answers. The donor dashboard opens a modal for that specific action. Cancelling sends no offer; reopening starts with empty answers. Declining invitations, withdrawing offers and medicine donations do not require the quiz.

My account does not contain a quiz. The required modal appears when the donor offers blood or accepts an invitation.

The API independently evaluates the seven answers: missing, incomplete or manipulated answers return 400; wait answers return 409 without saving an offer. Client-supplied readiness flags cannot bypass this. The existing 56-day database-based waiting period is still enforced.

## Question guidance

Seven questions cover age, weight, current health, recent donations anywhere, travel, tattoos/piercings and medication. Questions are based on [WHO donor guidance](https://www.who.int/campaigns/world-blood-donor-day/2020/who-can-give-blood), reviewed December 2, 2026. WHO says national/local blood-service rules must govern final selection; this project does not claim Lebanese medical policy has been clinically validated.

The quiz fetches the existing `GET /blood-donations/eligibility` when submitted to check LifeLink's recorded 56-day interval. It also asks about donations outside LifeLink. This interval is the existing application rule; a service may require a longer wait.

- **Wait before donating:** recorded waiting period, self-reported recent donation or current illness.
- **Check with the donation team first:** a review flag or any uncertain answer. Travel and medications do not trigger invented fixed waiting periods, and prescribed medication must not be stopped to donate.
- **Ready for donor screening:** no flag in this short pre-check. This is not medical approval, and does not guarantee donation is possible today.

Donation staff must still review full history, pregnancy/breastfeeding and other conditions, check haemoglobin and make the final decision. The quiz does not replace clinical screening or change matching availability. It now adds a required pre-check to the existing offer/acceptance rules.

For required screening, answers are sent with the offer/acceptance request for transient evaluation. Individual answers are not stored, logged or returned. Only `screening_status` (ready/review) and `screening_at` are saved on the donation record. Answers are not placed in local storage or reused for another offer. If the interval API fails, the modal does not permit submission.

## Staff review and collection

A review result allows a pending offer, clearly labelled for staff review in donor and admin views. It does not mean medical approval. Collection staff must discuss concerns privately and clear the donor. Admins must explicitly confirm `screening_reviewed: true` before recording receipt for a flagged offer. Completion is still limited to admins and records the reviewing admin/time through the existing `reviewed_by`, `reviewed_at` and audit log.

Older offers without a recorded pre-check are preserved, but also require explicit staff-clearance confirmation before completion. They are not backfilled as medically cleared. Accepted offers still do not increase blood stock, request progress or badges until physical collection is recorded.

## Upgrade an existing database

From `backend/`, run:

```sh
npm run db:migrate:screening
npm run db:migrate:screening:test
```

The first command upgrades the application database; the second upgrades the separate test database if it already exists. Both add only the two new columns and can be repeated safely. They do not reset users, donation records, statuses or blood stock. Fresh `db:setup` includes these columns in the single `database/schema.sql` file. Restart the server after upgrading.

## Swagger example

`POST /blood-donations` requires the answers, including for an independent blood-bank offer:

```json
{
  "screening": {
    "age": "yes",
    "weight": "yes",
    "well": "yes",
    "recent_donation": "no",
    "travel": "no",
    "tattoo": "no",
    "medication": "no"
  }
}
```

For a hospital request, also send `request_id`. To accept an invitation, send `accept: true` and the same seven-answer object to `PATCH /blood-donations/{id}/respond`. Answer truthfully; the example only demonstrates the format. Declining uses `accept: false` without screening.

## Where the code lives

- `frontend/Scripts/donorMilestones.js`: milestone thresholds and pure screening rules.
- `frontend/Scripts/donorProfile.js`: current badge and its existing API call.
- `frontend/Scripts/requiredScreening.js`: fresh questionnaire for one donation action.
- `backend/src/BLL/donorScreening.bll.js`: server-side evaluation.
- `backend/scripts/migrate-screening.js`: additive, repeatable database upgrade.
- `backend/tests/requiredScreening.test.js`: bypass prevention, staff review, invitations/reoffers, and parity across all 2,187 complete answer combinations.
- `frontend/Scripts/profile.js`: donor-only mounting and cleanup.
- `frontend/Styles/donor-profile.css`: responsive, theme-aware styling.
- `backend/tests/donorMilestones.test.js`: level boundaries and screening outcomes.
- `backend/tests/donorMilestoneCounts.test.js`: real API count, pagination and donor isolation.

From `backend/`, run `npm run lint` and `npm test` using the dedicated test database.
