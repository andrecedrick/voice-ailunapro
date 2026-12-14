import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { createRunMock, markActionCompletedMock, createChatMock } = vi.hoisted(() => ({
    createRunMock: vi.fn(),
    createChatMock: vi.fn(),
    markActionCompletedMock: vi.fn(),
}));
const setup = vi.hoisted(() => ({ status: 'connected', dismissed: false }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/context/AppConfigContext', () => ({ useAppConfig: () => ({ config: { deploymentMode: 'oss' } }) }));
vi.mock('@/context/DograhAccountContext', () => ({ useDograhAccount: () => ({ status: setup.status, refresh: vi.fn() }) }));
vi.mock('@/components/model-connections/DograhAccountConnect', () => ({
    DograhAccountConnectFlow: ({ onConnected }: { onConnected: () => Promise<void> }) => <button onClick={() => void onConnected()}>Approve on Dograh</button>,
}));

vi.mock("@/client/sdk.gen", () => ({
    createWorkflowRunApiV1WorkflowWorkflowIdRunsPost: createRunMock,
    streamTextChatSession: createChatMock,
}));

vi.mock("@/lib/auth", () => ({
    useAuth: () => ({
        isAuthenticated: true,
        user: { id: '1', organizationId: '1' },
        loading: false,
        getAccessToken: async () => "token",
    }),
}));

vi.mock("@/context/OnboardingContext", () => ({
    useOnboarding: () => ({ loading: false, hasCompletedAction: () => setup.dismissed, markActionCompleted: markActionCompletedMock }),
}));

vi.mock("posthog-js", () => ({ default: { capture: vi.fn() } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

vi.mock("@/components/onboarding/OnboardingTooltip", () => ({
    OnboardingTooltip: () => null,
}));

// Stand-in for the real tester: it only needs to show which run it was handed.
vi.mock("./workflow-tester/EmbeddedVoiceTester", () => ({
    EmbeddedVoiceTester: ({ workflowRunId }: { workflowRunId: number }) => (
        <div data-testid="voice-tester">run:{workflowRunId}</div>
    ),
}));

vi.mock("./workflow-tester/AiSimulatorPlaceholder", () => ({
    AiSimulatorPlaceholder: () => null,
}));

import { WorkflowTesterPanel } from "./WorkflowTesterPanel";

function renderPanel() {
    return render(
        <WorkflowTesterPanel
            workflowId={10124}
            disabled={false}
            disabledReason={null}
        />,
    );
}

async function startVoiceRun() {
    const runTest = await screen.findByRole("button", { name: /run test/i });
    fireEvent.click(runTest);
    const tester = await screen.findByTestId("voice-tester");
    return tester.textContent;
}

// Radix activates a tab on mousedown, not click.
const switchTo = (name: RegExp) =>
    fireEvent.mouseDown(screen.getByRole("tab", { name }), { button: 0 });

describe("WorkflowTesterPanel voice run lifecycle", () => {
    beforeEach(() => {
        setup.status = 'connected';
        setup.dismissed = false;
        createChatMock.mockReset();
        createChatMock.mockImplementation(async () => ({ stream: (async function* () {
            yield { type: 'complete', session: { workflow_run_id: 42, workflow_id: 10124, revision: 1, is_completed: false,
                session_data: { status: 'idle', turns: [], discarded_future: [] }, checkpoint: {} } };
        })() }));
        let nextRunId = 630140;
        createRunMock.mockReset();
        createRunMock.mockImplementation(async () => ({
            data: { id: nextRunId++ },
            error: undefined,
        }));
    });

    it("hands the tester the run it just created", async () => {
        renderPanel();

        expect(await startVoiceRun()).toBe("run:630140");
    });

    // BRAND: OSS calls run on the organization's own provider keys and never
    // stop on Dograh's hosted-model popup, even without a Dograh account.
    it('starts a Run Test directly without a Dograh account', async () => {
        setup.status = 'missing';
        renderPanel();
        fireEvent.click(await screen.findByRole('button', { name: /run test/i }));
        expect((await screen.findByTestId('voice-tester')).textContent).toBe('run:630140');
        expect(screen.queryByRole('dialog', { name: 'Set up AI models' })).toBeNull();
        expect(createRunMock).toHaveBeenCalledOnce();
    });

    it('does not prompt again when setup was dismissed earlier', async () => {
        setup.status = 'missing';
        setup.dismissed = true;
        renderPanel();
        expect(await startVoiceRun()).toBe('run:630140');
        expect(screen.queryByRole('dialog')).toBeNull();
    });

    it("releases the run id when the audio tab is left", async () => {
        // Leaving the tab unmounts the tester, which ends the call and completes
        // the run server-side. Re-offering a completed run is refused, so the
        // panel must come back to the empty state rather than reuse the id.
        renderPanel();
        await startVoiceRun();

        switchTo(/test chat/i);
        expect(await screen.findByRole('button', { name: 'Start Test' })).toBeTruthy();

        switchTo(/test audio/i);

        await waitFor(() =>
            expect(screen.queryByTestId("voice-tester")).toBeNull(),
        );
        expect(screen.getByRole("button", { name: /run test/i })).toBeTruthy();
    });

    it("mints a fresh run on the next test rather than reusing the old one", async () => {
        renderPanel();
        await startVoiceRun();

        switchTo(/test chat/i);
        switchTo(/test audio/i);
        await waitFor(() =>
            expect(screen.queryByTestId("voice-tester")).toBeNull(),
        );

        expect(await startVoiceRun()).toBe("run:630141");
        expect(createRunMock).toHaveBeenCalledTimes(2);
    });

    it('starts Test Chat directly without a Dograh account', async () => {
        setup.status = 'missing';
        renderPanel();
        await screen.findByRole('button', { name: /run test/i });
        switchTo(/test chat/i);
        fireEvent.click(await screen.findByRole('button', { name: 'Start Test' }));
        expect(await screen.findByRole('button', { name: 'End chat' })).toBeTruthy();
        expect(screen.queryByRole('dialog', { name: 'Set up AI models' })).toBeNull();
        expect(createChatMock).toHaveBeenCalledOnce();
        expect(createRunMock).not.toHaveBeenCalled();
    });
});
