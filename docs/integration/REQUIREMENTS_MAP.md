# P1 requirements map: BA → API → web client

Authoritative requirements: `docs/BA_Malafei_Mikita.docx` (Appendix A, MVP = Must stories). Supported operations:
`docs/api/openapi.yaml`. `docs/BA_Ivanova_Hanna.docx` and the original mock-up are kept unchanged as Hanna's assessed
work (tag `assessed-frontend-2026-12-03`); mock-up features outside the authoritative BA are not implemented.

| Story | Requirement (short) | API operations | Web client |
|---|---|---|---|
| US-01 | Register (adult confirmation, all current consents - AQ-4), sign in | `listConsentDocuments`, `register`, `login`, `getMe` | Registration, Login, session restore |
| US-30 | Server-side authorization; missing/invalid token → 401 | all (Bearer JWT) | 401 → sign-in screen, 403/404 messages |
| US-04 | Delete account and personal records after explicit confirmation | `deleteMyAccount` | Settings → Account |
| LEG-4 (Q6) | Access/export own data | `exportMyData` | Settings → Account (JSON download) |
| LEG-2 (Q7) | Consent records, withdrawal | `listMyConsents`, `withdrawConsent` | Settings → Account |
| US-02 | Profile and goal; energy target is entered, not calculated | `getMyProfile`, `saveMyProfile`, `getReferenceData` | Settings → Profile (onboarding when `hasProfile = false`) |
| US-03 | Daily constraints: time, equipment, ingredients, exclusions | `getDailyConstraints`, `saveDailyConstraints` | Settings → Today's constraints (shows plan impact) |
| US-05, US-31 | Food search with provider fallback | `searchFoods` | Nutrition → search (`providerStatus` shown) |
| US-06 | Log and correct food entries | `createFoodEntry`, `updateFoodEntry`, `deleteFoodEntry`, `listFoodEntries` | Nutrition diary |
| US-07 | Consumed / target / remaining | `getNutritionSummary` | Nutrition, Dashboard |
| US-08 | Reuse saved or recent meals | `listRecentFoodEntries`, `listSavedMeals`, `createSavedMeal`, `logSavedMeal` | Nutrition |
| US-09 | Daily meal plan from goal and constraints | `suggestMealPlan`, `listMeals`, `createPlan` | Create plan |
| US-12 | Schedule a workout with a duration | `listExercises`, `createPlan` (WORKOUT items) | Create plan |
| US-10, US-14 | Replace a planned meal / exercise with a feasible alternative | `getMealOptions`, `getExerciseOptions`, `replacePlanItem` | Replace item |
| US-13 | Mark items completed / skipped / changed / missed | `recordPlanItemStatus`, `createActivityEntry` | Dashboard, Workouts |
| US-15 | Significant deviations (>= 200 kcal, skipped/missed, infeasible) | `listOpenDeviations`, `recoveryRequired` | Dashboard banner, Recovery |
| US-16, US-17 | Proposal for the remaining day with a reason per change | `createRecoveryProposal`, `getRecoveryProposal` | Recovery |
| US-18 | ACCEPT / EDIT / REJECT with baseVersion; stale → 409; invalid edit → 400 | `decideRecoveryProposal` | Recovery (per-change edit, Q12) |
| US-19 | No feasible combination → 422 with blocking constraints | `createRecoveryProposal` | Recovery (explanation + link to constraints) |
| US-20 | Daily dashboard of a selected date | `getDaySummary`, `getPlanByDate` | Dashboard, Day review |
| US-23–US-26 | Responsive, loading/empty/error states, form help, keyboard access | — | all pages |

Post-MVP stories (US-11, US-21, US-22, US-25 extras, US-27/28, US-34–US-38) are not part of P1 unless approved.
The Day review page shows one selected date (US-20); it is not the multi-day history of US-21.

Not supported by the authoritative BA and removed from the integrated client: weight / target weight / height / age
fields, weight trend, reminders, newsletter, user display name (the API has no name field; the e-mail is shown).
