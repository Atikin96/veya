import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Registration from "./Registration";
import { authApi } from "../../api/auth.api";
import { ApiError } from "../../api/errors";
import { useAuth } from "../../auth/AuthContext";
import { authState } from "../../test/auth-mock";
import type { ConsentDocument } from "../../api/types";

vi.mock("../../auth/AuthContext", () => ({ useAuth: vi.fn() }));
vi.mock("../../api/auth.api", () => ({
  authApi: { getConsentDocuments: vi.fn(), register: vi.fn() },
}));

const documents: ConsentDocument[] = [
  {
    consentDocumentId: 1,
    consentType: "PRIVACY_NOTICE",
    version: "1.0",
    publishedOn: "2026-01-01",
    summary: "How VEYA processes your data.",
  },
  {
    consentDocumentId: 2,
    consentType: "HEALTH_DATA_CONSENT",
    version: "1.0",
    publishedOn: "2026-01-01",
    summary: "Processing of nutrition and activity records.",
  },
];

function renderPage() {
  render(
    <MemoryRouter initialEntries={["/register"]}>
      <Routes>
        <Route path="/register" element={<Registration />} />
        <Route path="/settings" element={<p>Settings page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("Email"), "new@example.com");
  await user.type(screen.getByLabelText("Password"), "secret123");
  await user.type(screen.getByLabelText("Confirm password"), "secret123");
  await user.click(screen.getByRole("checkbox", { name: /18 or older/i }));
  await user.click(await screen.findByRole("checkbox", { name: /privacy notice/i }));
  await user.click(screen.getByRole("checkbox", { name: /explicit consent/i }));
}

describe("Registration (US-01)", () => {
  let state: ReturnType<typeof authState>;

  beforeEach(() => {
    state = authState({ status: "anonymous", account: null });
    vi.mocked(useAuth).mockReturnValue(state);
    vi.mocked(authApi.getConsentDocuments).mockResolvedValue(documents);
  });

  it("renders the consent documents served by the API", async () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
    expect(await screen.findByRole("checkbox", { name: /privacy notice \(version 1.0\)/i })).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /explicit consent/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/name/i)).toBeNull();
  });

  it("does not crash when the API answers with something other than a list of documents", async () => {
    vi.mocked(authApi.getConsentDocuments).mockResolvedValue(
      "<!doctype html><html></html>" as unknown as ConsentDocument[],
    );
    renderPage();

    expect(await screen.findByText(/unexpected answer/i)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Create your account" })).toBeInTheDocument();
  });

  it("shows validation errors and does not call the API for an empty form", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole("checkbox", { name: /privacy notice/i });

    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText("Please enter your email.")).toBeInTheDocument();
    expect(screen.getByText("Please enter a password.")).toBeInTheDocument();
    expect(screen.getByText("You must confirm that you are 18 or older.")).toBeInTheDocument();
    expect(screen.getByText(/accept the privacy notice and the health data consent/i)).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it("requires every consent document", async () => {
    const user = userEvent.setup();
    renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("checkbox", { name: /explicit consent/i }));

    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText(/accept the privacy notice and the health data consent/i)).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it("rejects mismatched passwords", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText("Password"), "secret123");
    await user.type(screen.getByLabelText("Confirm password"), "secret124");

    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
  });

  it("registers with all consent ids, signs in and continues with the profile", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.register).mockResolvedValue({
      userId: "u",
      email: "new@example.com",
      adultConfirmedAt: "2026-12-09T10:00:00Z",
      createdAt: "2026-12-09T10:00:00Z",
      hasProfile: false,
    });
    renderPage();
    await fillValidForm(user);

    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(authApi.register).toHaveBeenCalledWith({
      email: "new@example.com",
      password: "secret123",
      adultConfirmed: true,
      consentDocumentIds: [1, 2],
    });
    expect(state.login).toHaveBeenCalledWith("new@example.com", "secret123");
    expect(await screen.findByText("Settings page")).toBeInTheDocument();
  });

  it("explains an already registered email", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.register).mockRejectedValue(
      new ApiError(409, "EMAIL_ALREADY_REGISTERED", "Email already registered"),
    );
    renderPage();
    await fillValidForm(user);

    await user.click(screen.getByRole("button", { name: /create account/i }));

    expect(await screen.findByText(/already exists/i)).toBeInTheDocument();
    expect(state.login).not.toHaveBeenCalled();
  });

  it("never writes the password to browser storage", async () => {
    const user = userEvent.setup();
    vi.mocked(authApi.register).mockResolvedValue({
      userId: "u",
      email: "new@example.com",
      adultConfirmedAt: "x",
      createdAt: "x",
      hasProfile: false,
    });
    renderPage();
    await fillValidForm(user);
    await user.click(screen.getByRole("button", { name: /create account/i }));
    await screen.findByText("Settings page");

    const stored = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage });
    expect(stored).not.toContain("secret123");
  });
});