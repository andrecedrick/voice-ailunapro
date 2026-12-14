import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DograhAccountState } from "@/context/DograhAccountContext";

import BillingPage from "./page";

const mocks = vi.hoisted(() => ({
    getCredits: vi.fn(), push: vi.fn(), error: vi.fn(),
    params: new URLSearchParams(),
    auth: { isAuthenticated: true, loading: false, user: { id: 1 } },
    config: { deploymentMode: "saas", backendStatus: "reachable" },
    dograh: { status: "connected" as DograhAccountState, isChecking: false, refresh: vi.fn() },
    useDograhAccount: vi.fn(),
}));
vi.mock("next/navigation", () => ({
    useRouter: () => ({ push: mocks.push }), useSearchParams: () => mocks.params,
}));
vi.mock("@/client/sdk.gen", () => ({
    getBillingCreditsApiV1OrganizationsBillingCreditsGet: mocks.getCredits,
    createMpsCreditPurchaseUrlApiV1OrganizationsUsageMpsCreditsPurchaseUrlPost: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/context/AppConfigContext", () => ({
    useAppConfig: () => ({ config: mocks.config, loading: false }),
}));
vi.mock("@/context/OrgConfigContext", () => ({
    useOrgConfig: () => ({ orgContext: { organization_id: 42 }, loading: false }),
}));
vi.mock("@/context/DograhAccountContext", () => ({
    useDograhAccount: mocks.useDograhAccount,
}));
vi.mock("@/hooks/useOrganizationTimezone", () => ({
    useOrganizationTimezone: () => "America/Los_Angeles",
}));
vi.mock("@/lib/metaPixel", () => ({ trackMetaInitiateCheckout: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: vi.fn(), message: vi.fn() } }));
// BRAND: Voice AiLunaPro subscription endpoints (OSS billing view).
vi.mock("@/lib/ailunapro-api", () => ({
    billingApi: {
        plans: vi.fn().mockResolvedValue({ data: { billing_enabled: true, trial_days: 7, trial_minutes_cap: 50, plans: [
            { id: "prod_s", name: "Starter", currency: "eur", monthly_amount: 4900, interval: "month",
              included_minutes: 300, overage_per_minute: "9" },
        ] } }),
        status: vi.fn().mockResolvedValue({ data: { billing_enabled: true, subscribed: false, status: null,
            plan_name: null, included_minutes: 0, trial_minutes_used: 0, trial_minutes_cap: 50,
            trial_ends_at: null, current_period_end: null } }),
        checkout: vi.fn(), portal: vi.fn(),
    },
    growthApi: {
        founders: vi.fn().mockResolvedValue({ data: { open: false } }),
    },
    partnerRef: () => null,
    errorDetail: () => undefined,
}));

const response = {
    data: { remaining_credits: 1000, total_credits_used: 25, ledger_entries: [],
        total_count: 101, total_pages: 3, page: 1 },
};

beforeEach(() => {
    vi.clearAllMocks();
    mocks.params = new URLSearchParams();
    mocks.auth.loading = false;
    mocks.config.deploymentMode = "saas";
    mocks.config.backendStatus = "reachable";
    mocks.dograh.status = "connected";
    mocks.dograh.isChecking = false;
    mocks.dograh.refresh.mockResolvedValue(undefined);
    mocks.useDograhAccount.mockReturnValue(mocks.dograh);
    mocks.getCredits.mockResolvedValue(response);
});

// BRAND: upstream 1.54 gates OSS billing on a connected Dograh account. Voice
// AiLunaPro bills OSS installs through its own Stripe subscription panel, so
// the Dograh account is never consulted and never replaces the page.
describe("Dograh account independence", () => {
    it.each(["missing", "invalid", "loading"] as const)("keeps the Voice AiLunaPro plans in OSS mode when the Dograh account is %s", async status => {
        mocks.config.deploymentMode = "oss";
        mocks.dograh.status = status;
        render(<BillingPage />);
        await screen.findByText("Starter");
        expect(mocks.useDograhAccount).toHaveBeenCalledWith(false);
        expect(screen.queryByRole("link", { name: /Dograh account/ })).toBeNull();
    });

    it("keeps the Voice AiLunaPro plans in OSS mode when the credit endpoint fails", async () => {
        mocks.config.deploymentMode = "oss";
        mocks.getCredits.mockResolvedValueOnce({ error: { detail: "Unable to load credit balance" } });
        render(<BillingPage />);
        await screen.findByText("Starter");
    });

    it("keeps cloud billing independent of self-hosted connection status", async () => {
        mocks.config.deploymentMode = "saas";
        mocks.dograh.status = "missing";
        render(<BillingPage />);
        await screen.findByText("Credit Ledger");
        expect(mocks.useDograhAccount).toHaveBeenCalledWith(false);
        expect(screen.getByRole("button", { name: "Add Credits" })).toBeDefined();
    });
});

describe("billing ledger filters", () => {
    it("does not offer checkout while the backend is unreachable", async () => {
        // BRAND: OSS shows our plans, never Dograh credits, so check the hosted view.
        mocks.config.deploymentMode = "saas";
        mocks.config.backendStatus = "unreachable";
        render(<BillingPage />);
        await screen.findByText("Credit balance");
        expect(screen.queryByRole("button", { name: "Add Credits" })).toBeNull();
    });

    it("shows each Agent Builder charge with request quantity and small-credit precision", async () => {
        mocks.getCredits.mockResolvedValue({ data: {
            ...response.data,
            total_count: 2, total_pages: 1,
            ledger_entries: [
                { id: 2, entry_type: "debit", origin: "agent_builder", metric_code: "agent_builder",
                    billable_quantity: 1, quantity_unit: "request", credits_delta: -0.002,
                    balance_after: 49.997, created_at: "2026-11-05T19:00:00Z" },
                { id: 1, entry_type: "debit", origin: "agent_builder", metric_code: "agent_builder",
                    billable_quantity: 1, quantity_unit: "request", credits_delta: -0.001,
                    balance_after: 49.999, created_at: "2026-11-05T18:00:00Z" },
            ],
        } });
        render(<BillingPage />);
        await screen.findByText("-0.001");
        expect(screen.getByText("-0.002")).toBeTruthy();
        expect(screen.getAllByText("1 request")).toHaveLength(2);
        const rows = screen.getAllByRole("row").filter(row => row.textContent?.includes("Agent Builder"));
        expect(rows).toHaveLength(2);
        expect(rows[0].querySelector("td")?.textContent).not.toBe(rows[1].querySelector("td")?.textContent);
    });

    it("waits for auth and defaults to all activity for all time", async () => {
        mocks.auth.loading = true;
        const view = render(<BillingPage />);
        expect(mocks.getCredits).not.toHaveBeenCalled();
        mocks.auth.loading = false;
        view.rerender(<BillingPage />);
        await screen.findByText("Credit Ledger");
        expect(mocks.getCredits.mock.calls[0][0].query).toEqual({
            page: 1, limit: 50, timezone: "America/Los_Angeles",
        });
        expect(screen.getByRole("combobox", { name: "Activity" }).textContent).toBe("All activity");
        expect(screen.getByText("All-time credits used")).toBeTruthy();
    });

    it("resets pagination when selecting Credit", async () => {
        mocks.params = new URLSearchParams("page=3");
        Element.prototype.scrollIntoView = vi.fn();
        render(<BillingPage />);
        await screen.findByText("Credit Ledger");
        fireEvent.keyDown(screen.getByRole("combobox", { name: "Activity" }), { key: "Enter" });
        fireEvent.click(await screen.findByRole("option", { name: "Credit" }));
        expect(mocks.push).toHaveBeenCalledWith("/billing?activity=credit", { scroll: false });
    });

    it("restores URL filters and resets pagination when dates are applied", async () => {
        mocks.params = new URLSearchParams("activity=debit&period=custom&start_date=2026-03-01&end_date=2026-03-31&page=3");
        render(<BillingPage />);
        await screen.findByText("Credit Ledger");
        expect(mocks.getCredits.mock.calls[0][0].query).toEqual({
            page: 3, limit: 50, entry_type: "debit", start_date: "2026-03-01",
            end_date: "2026-03-31", timezone: "America/Los_Angeles",
        });
        fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-03-08" } });
        fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-03-08" } });
        expect(mocks.getCredits).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: "Apply dates" }));
        expect(mocks.push).toHaveBeenCalledWith(
            "/billing?activity=debit&period=custom&start_date=2026-03-08&end_date=2026-03-08", { scroll: false },
        );
    });

    it("keeps activity and dates when paging, and restores All activity", async () => {
        mocks.params = new URLSearchParams("activity=all&period=custom&start_date=2026-06-01&end_date=2026-06-30");
        render(<BillingPage />);
        await screen.findByText("Credit Ledger");
        expect(mocks.getCredits.mock.calls[0][0].query.entry_type).toBeUndefined();
        fireEvent.click(screen.getByRole("button", { name: "Next" }));
        expect(mocks.push).toHaveBeenCalledWith(
            "/billing?activity=all&period=custom&start_date=2026-06-01&end_date=2026-06-30&page=2", { scroll: false },
        );
    });

    it("ignores stale responses after filters change", async () => {
        let resolveFirst!: (value: typeof response) => void;
        mocks.getCredits.mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }));
        const view = render(<BillingPage />);
        mocks.params = new URLSearchParams("activity=debit");
        view.rerender(<BillingPage />);
        await screen.findByText("Credit Ledger");
        expect(mocks.getCredits.mock.calls[0][0].signal.aborted).toBe(true);
        await act(async () => resolveFirst({ data: { ...response.data, total_credits_used: 999 } }));
        expect(screen.queryByText("999")).toBeNull();
    });

    it("shows filter failures instead of an empty or stale result", async () => {
        mocks.getCredits.mockResolvedValue({ error: { detail: "Invalid billing date range or timezone" } });
        render(<BillingPage />);
        await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Invalid billing date range or timezone"));
        expect(screen.queryByText("No entries match these filters.")).toBeNull();
    });

    it("shows Voice AiLunaPro plans instead of Dograh credits in OSS mode", async () => {
        mocks.config.deploymentMode = "oss";
        render(<BillingPage />);
        await screen.findByText("Starter");
        expect(screen.queryByText("Credits remaining")).toBeNull();
        expect(screen.queryByText(/app\.dograh\.com/)).toBeNull();
        expect(screen.queryByLabelText("Activity")).toBeNull();
        expect(screen.queryByRole("button", { name: "Add Credits" })).toBeNull();
        expect(screen.queryByRole("link", { name: "Invoices" })).toBeNull();
    });
});
