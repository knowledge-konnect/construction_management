// A plan chosen before sign-up (for example from a link with ?plan=Builder). Only the display name is kept, in
// sessionStorage for the length of the visit, so it survives the step from creating an account to company setup.
// It is not saved to the account: sign-up always starts on the free plan.
const SELECTED_PLAN_KEY = 'builderdocs-selected-plan';
const KNOWN_PLANS = ['Builder', 'Construction Team'];

export function normalizeSelectedPlan(value: string | null | undefined): string | null {
    const match = KNOWN_PLANS.find((name) => name.toLowerCase() === (value ?? '').trim().toLowerCase());
    return match ?? null;
}

export function writeSelectedPlan(plan: string | null) {
    try {
        if (plan) window.sessionStorage.setItem(SELECTED_PLAN_KEY, plan);
        else window.sessionStorage.removeItem(SELECTED_PLAN_KEY);
    } catch {
        /* storage unavailable: the plan note is only a courtesy */
    }
}

export function readSelectedPlan(): string | null {
    try {
        return normalizeSelectedPlan(window.sessionStorage.getItem(SELECTED_PLAN_KEY));
    } catch {
        return null;
    }
}
