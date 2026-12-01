# CRO Action Plan: shop.example.com
**Score:** 57/100 · **Test readiness:** NOT_TESTABLE (baseline ASSUMED)

## Critical
No Critical findings.

## High
### [H-1] The headline does not say what is sold (F-01)
- **Fix:** Say what is sold and for whom in the headline.
- **Effort:** Easy · **How to validate:** ship + baseline

### [H-2] The main button does not say where it goes (F-02)
- **Fix:** Use a filled button that reads "Shop coffee".
- **Effort:** Easy · **How to validate:** ship + baseline

## Medium
### [M-1] No reviews or guarantee near the products (F-03)
- **Fix:** Add real reviews and the returns terms beside the products.
- **Effort:** Medium · **How to validate:** ship + baseline

### [M-2] Prices are missing from the product cards (F-04)
- **Fix:** Show the price on every card.
- **Effort:** Easy · **How to validate:** ship + baseline

### [M-3] Purchases are not visibly tracked (F-05)
- **Fix:** Send a purchase event with value and order number.
- **Effort:** Medium · **How to validate:** ship + baseline

### [M-4] The largest element loads slowly on a phone (F-06)
- **Fix:** Reduce the size of the first-screen assets and re-measure.
- **Effort:** Medium · **How to validate:** ship + baseline

## Low
### [L-1] Supporting text is faint (F-07)
- **Fix:** Darken the supporting text.
- **Effort:** Easy · **How to validate:** ship + baseline

### [L-2] Delivery information is hard to find (F-08)
- **Fix:** State delivery cost and timing under the button.
- **Effort:** Easy · **How to validate:** ship + baseline

## Research Plan
1. **Confirm the baseline:** count orders and visits for the last 3 months.
2. **Usability tests:** ask 5 target buyers to find and buy a bag of coffee, thinking aloud.
3. **One-question poll:** "What stopped you from ordering today?"
4. **Ship and measure:** compare the order rate for 4 weeks before and after each batch of fixes.
