import { afterEach, beforeEach, expect, rs, test } from "@rstest/core";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "react-router";
import * as actualAgents from "@/lib/agents" with { rstest: "importActual" };
import * as actualOAuth from "@/lib/oauth" with { rstest: "importActual" };
import * as actualPictureLibrary from "@/lib/pictureLibrary" with { rstest: "importActual" };
import type { fetchSession, logout, SessionInfo } from "@/lib/session";
import { createTestRouter } from "@/router";

type DialogProps = { open: boolean; mode: string; onSignedIn: () => void; onClose: () => void };

function FakeDialog(props: DialogProps) {
  return props.open ? (
    <div role="dialog" aria-label={`dialog-${props.mode}`}>
      <button type="button" onClick={props.onSignedIn}>
        finish sign-in
      </button>
      <button type="button" onClick={props.onClose}>
        close dialog
      </button>
    </div>
  ) : null;
}

const mocks = rs.hoisted(() => ({
  fetchSession: rs.fn<typeof fetchSession>(),
  logout: rs.fn<typeof logout>(),
  submitConsent: rs.fn<typeof actualOAuth.submitConsent>(),
  fetchOAuthRequest: rs.fn<typeof actualOAuth.fetchOAuthRequest>(),
  listAllAgents: rs.fn<typeof actualAgents.listAllAgents>(),
  listLibraryPictures: rs.fn<typeof actualPictureLibrary.listLibraryPictures>(),
  uploadLibraryPicture: rs.fn<typeof actualPictureLibrary.uploadLibraryPicture>(),
}));

rs.mock("@/lib/session", () => ({ fetchSession: mocks.fetchSession, logout: mocks.logout }));
rs.mock("@/lib/login", () => ({ login: rs.fn() }));
rs.mock("@/lib/oauth", () => ({
  ...actualOAuth,
  submitConsent: mocks.submitConsent,
  fetchOAuthRequest: mocks.fetchOAuthRequest,
}));
rs.mock("@/lib/agents", () => ({
  ...actualAgents,
  listAllAgents: mocks.listAllAgents,
}));
rs.mock("@/lib/pictureLibrary", () => ({
  ...actualPictureLibrary,
  listLibraryPictures: mocks.listLibraryPictures,
  uploadLibraryPicture: mocks.uploadLibraryPicture,
}));
rs.mock("@/components/landing/LoginDialog", () => ({ LoginDialog: FakeDialog }));

const PENDING = "susu.oauth.pending";
const REDIRECT = "http://localhost:51234/cb?code=abc";
const DENIED = "http://localhost:51234/cb?error=access_denied";
const assign = rs.fn();

const SESSION: SessionInfo = {
  userId: "u",
  orgId: "o",
  name: "Ada",
  email: "ada@example.com",
  emailVerified: false,
  picture: null,
};

const REQUEST_VIEW: actualOAuth.OAuthRequestView = {
  clientName: "Claude Code",
  clientHost: "claude.ai",
  clientId: "https://claude.ai/oauth/client.json",
  redirectHost: "localhost:51234",
  resource: "https://app.susu.dev",
  resourceName: "Susu Pages",
  scopes: ["pages:read", "pages:write", "mcp:read", "mcp:write"],
  openid: false,
  expiresAt: 1700000600,
};

const ACTIVE_AGENT: actualAgents.Agent = {
  id: "agent-1",
  name: "Coding Assistant",
  scopes: ["agent:read", "org:read", "sandbox:create", "sandbox:revoke"],
  appScopes: ["pages:read", "pages:write", "mcp:read", "mcp:write"],
  status: "active",
  createdAt: 1700000000,
  labels: [],
  picture: "sprite:cape",
};

const BARE_AGENT: actualAgents.Agent = {
  id: "agent-2",
  name: "Minimal Bot",
  scopes: [],
  appScopes: [],
  status: "active",
  createdAt: 1700000001,
  labels: [],
};

const renderAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} />);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

beforeEach(() => {
  sessionStorage.clear();
  assign.mockReset();
  mocks.fetchSession.mockReset();
  mocks.submitConsent.mockReset();
  mocks.fetchOAuthRequest.mockReset().mockResolvedValue(REQUEST_VIEW);
  mocks.listAllAgents.mockReset().mockResolvedValue({ ok: true, data: [] });
  mocks.listLibraryPictures.mockReset().mockResolvedValue({ ok: true, data: { pictures: [] } });
  mocks.uploadLibraryPicture.mockReset();
  rs.stubGlobal("location", { ...window.location, assign });
});

afterEach(() => {
  rs.unstubAllGlobals();
});

test("with no request anywhere it shows an incomplete-link alert and calls nothing", async () => {
  renderAt("/oauth/consent");
  expect(await screen.findByRole("alert")).toHaveTextContent("looks incomplete");
  expect(mocks.fetchSession).not.toHaveBeenCalled();
  expect(mocks.fetchOAuthRequest).not.toHaveBeenCalled();
});

test("when GET /api/oauth/request fails it shows an invalid_request error and clears storage", async () => {
  sessionStorage.setItem(PENDING, "stored");
  mocks.fetchOAuthRequest.mockResolvedValue(null);
  mocks.fetchSession.mockResolvedValue(SESSION);
  renderAt("/oauth/consent");

  expect(await screen.findByRole("alert")).toHaveTextContent("invalid or has expired");
  expect(sessionStorage.getItem(PENDING)).toBeNull();
  expect(mocks.listAllAgents).not.toHaveBeenCalled();
});

test("signed-out flow opens login dialog, supports register, and loads agents after sign-in", async () => {
  mocks.fetchSession.mockResolvedValueOnce(null).mockResolvedValueOnce(SESSION);
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [ACTIVE_AGENT] });
  renderAt("/oauth/consent?request=sealed");

  await screen.findByRole("dialog", { name: "dialog-login" });
  expect(sessionStorage.getItem(PENDING)).toBe("sealed");

  await userEvent.click(screen.getByRole("button", { name: "close dialog" }));
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "close dialog" }));
  await userEvent.click(screen.getByRole("button", { name: /Create an account/ }));
  expect(await screen.findByRole("dialog", { name: "dialog-register" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  expect(await screen.findByRole("radio", { name: /Coding Assistant/ })).toBeInTheDocument();
});

test("cancelling while signed out abandons when no session exists, or refuses when one does", async () => {
  mocks.fetchSession.mockResolvedValue(null);
  const first = renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("dialog");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(
    await screen.findByRole("heading", { name: "Authorization cancelled" }),
  ).toBeInTheDocument();
  expect(mocks.submitConsent).not.toHaveBeenCalled();
  expect(sessionStorage.getItem(PENDING)).toBeNull();
  first.unmount();

  mocks.fetchSession.mockResolvedValueOnce(null).mockResolvedValueOnce(SESSION);
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: DENIED });
  renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("dialog");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(DENIED));
  expect(mocks.submitConsent).toHaveBeenCalledWith("sealed", false, undefined);
});

test("existing agent picker shows request context, filters non-selectable agents, and warns on missing permissions", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listAllAgents.mockResolvedValue({
    ok: true,
    data: [
      { ...ACTIVE_AGENT, id: "sb", name: "Sandboxed", sandboxId: "sb-1" },
      { ...ACTIVE_AGENT, id: "rev", name: "Revoked", status: "revoked" },
      ACTIVE_AGENT,
      BARE_AGENT,
    ],
  });
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });

  renderAt("/oauth/consent?request=sealed");

  expect(await screen.findByText("Choose which agent acts for Claude Code.")).toBeInTheDocument();
  // Request context shows verified host, resource name, and plain-English permissions
  expect(screen.getByText("claude.ai")).toBeInTheDocument();
  expect(screen.getByText("Susu Pages")).toBeInTheDocument();
  expect(screen.queryByText("pages:read")).not.toBeInTheDocument();
  expect(screen.queryByText("Sandboxed")).not.toBeInTheDocument();
  expect(screen.queryByText("Revoked")).not.toBeInTheDocument();

  const firstRadio = screen.getByRole("radio", { name: /Coding Assistant/ });
  const secondRadio = screen.getByRole("radio", { name: /Minimal Bot/ });
  expect(firstRadio).toBeChecked();
  expect(screen.getByText("No permissions")).toBeInTheDocument();

  // Clicking "+3 more" expands all permissions and toggles to "Show less" without changing selection
  const expandButton = screen.getByRole("button", { name: "+3 more" });
  expect(expandButton).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByText("Delete sandboxes")).not.toBeInTheDocument();
  await userEvent.click(expandButton);
  expect(screen.getByText("Delete sandboxes")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Show less" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await userEvent.click(screen.getByRole("button", { name: "Show less" }));
  expect(screen.queryByText("Delete sandboxes")).not.toBeInTheDocument();
  expect(firstRadio).toBeChecked();

  await userEvent.click(secondRadio);
  expect(secondRadio).toBeChecked();
  expect(screen.getByText(/Missing requested access:/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent).toHaveBeenCalledWith("sealed", true, { id: "agent-2" });
  expect(sessionStorage.getItem(PENDING)).toBeNull();
});

test("create new agent with standard and read-only presets partitions scopes and appScopes", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.fetchOAuthRequest.mockResolvedValue({
    ...REQUEST_VIEW,
    scopes: ["pages:read", "pages:share"],
  });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [ACTIVE_AGENT] });
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });

  renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("radio", { name: /Coding Assistant/ });

  // Switch to create mode and back once to verify progressive disclosure
  await userEvent.click(screen.getByRole("button", { name: "Create new agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Use an existing agent" }));
  await userEvent.click(screen.getByRole("button", { name: "Create new agent" }));

  // Defaults to clientName and collapses Appearance (including Agent name) by default
  expect(screen.getByText("Claude Code")).toBeInTheDocument();
  expect(screen.getByLabelText("Agent name")).not.toBeVisible();
  expect(screen.queryByRole("button", { name: "Kavi" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  expect(screen.getByText(/· Preset$/)).toBeInTheDocument();

  // Expand Appearance to customize Agent name and sprite
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  const nameInput = screen.getByLabelText("Agent name");
  expect(nameInput).toHaveValue("Claude Code");

  // Empty name validation after clearing default
  await userEvent.clear(nameInput);
  expect(screen.getByText("Untitled agent")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(screen.getByText("Please enter a name for this agent.")).toBeInTheDocument();
  expect(mocks.submitConsent).not.toHaveBeenCalled();

  // Overlong name validation
  await userEvent.click(nameInput);
  await userEvent.paste("a".repeat(257));
  expect(
    screen.getByText("Please enter a shorter, plain agent name without invisible characters."),
  ).toBeInTheDocument();

  // Valid name + pick sprite + test Read-only then back to Standard (includes requested pages:share)
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "  My MCP Agent  ");
  await userEvent.click(screen.getByRole("button", { name: "Kavi" }));
  expect(screen.getByRole("button", { name: "Kavi" })).toHaveAttribute("aria-pressed", "true");

  await userEvent.click(screen.getByRole("button", { name: "Read-only" }));
  expect(screen.getByRole("button", { name: "Read-only" })).toHaveAttribute("aria-pressed", "true");

  await userEvent.click(screen.getByRole("button", { name: "Standard" }));

  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));

  const expected = actualAgents.splitAgentPermissions(
    actualAgents.resolveStandardPermissions(["pages:read", "pages:share"]),
  );
  expect(expected.appScopes).toContain("pages:share");
  expect(mocks.submitConsent).toHaveBeenCalledWith("sealed", true, {
    new: {
      name: "My MCP Agent",
      picture: "sprite:nehru",
      scopes: expected.scopes,
      appScopes: expected.appScopes,
    },
  });
});

test("create new agent with custom unified permissions including advanced section", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.fetchOAuthRequest.mockResolvedValue({
    ...REQUEST_VIEW,
    clientName: null,
    clientHost: "mcp.example",
    redirectHost: null,
    resourceName: null,
    scopes: [],
    openid: true,
  });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });
  mocks.submitConsent.mockResolvedValue({ ok: true, redirect: REDIRECT });

  renderAt("/oauth/consent?request=sealed");
  expect(await screen.findByRole("heading", { name: "Authorize mcp.example" })).toBeInTheDocument();
  expect(screen.getByText("Sign-in identity")).toBeInTheDocument();

  await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
  const nameInput = screen.getByLabelText("Agent name");
  expect(nameInput).toHaveAttribute("placeholder", "e.g. Claude Code");
  expect(nameInput).toHaveValue("mcp.example");
  await userEvent.clear(nameInput);
  await userEvent.type(nameInput, "Custom Bot");

  // Start from Read-only, then switch to Custom so selection carries over
  await userEvent.click(screen.getByRole("button", { name: "Read-only" }));
  await userEvent.click(screen.getByRole("button", { name: "Custom" }));

  // Uncheck Read via MCP, check Edit pages, and check advanced + admin permissions
  await userEvent.click(screen.getByLabelText(/Read via MCP/));
  await userEvent.click(screen.getByLabelText(/Edit pages/));
  await userEvent.click(screen.getByText("Advanced account access"));
  await userEvent.click(screen.getByLabelText(/Delete members/));
  await userEvent.click(screen.getByLabelText(/Delete invitations/));
  expect(screen.getByText("2 selected")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent).toHaveBeenCalledWith("sealed", true, {
    new: {
      name: "Custom Bot",
      picture: expect.stringMatching(/^sprite:(courier|blazer|cape|coat|nehru|sari)$/),
      scopes: ["agent:read", "org:read", "directory:read", "member:revoke", "invitation:revoke"],
      appScopes: ["pages:read", "pages:write"],
    },
  });
});

test("create new agent rejects invalid empty monogram on consent", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.fetchOAuthRequest.mockResolvedValue({
    ...REQUEST_VIEW,
    clientHost: null,
    clientName: null,
  });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });

  renderAt("/oauth/consent?request=sealed");
  await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
  const nameInput = screen.getByLabelText("Agent name");
  expect(nameInput).toHaveValue("");
  await userEvent.type(nameInput, "Mono Bot");
  await userEvent.click(screen.getByRole("button", { name: "Initials" }));
  await userEvent.clear(screen.getByLabelText(/Initials/));
  expect(screen.getByText(/No picture/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/selected picture isn't valid/);
  expect(mocks.submitConsent).not.toHaveBeenCalled();

  // Shuffle from incomplete initials recovers to a preset; Shuffle in preset/initials cycles.
  await userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  expect(screen.getByText(/· Preset$/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Initials" }));
  expect(screen.getByText(/initials$/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Shuffle" }));
  expect(screen.getByText(/initials$/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("button", { name: "Initials" })).toBeNull();
});

test("create new agent with photo from library submits picture:<id> in one consent call", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.fetchOAuthRequest.mockResolvedValue(REQUEST_VIEW);
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });
  mocks.listLibraryPictures.mockResolvedValueOnce({
    ok: true,
    data: {
      pictures: [
        {
          id: "pic_1",
          url: "https://auth.susu.dev/picture/tok1/256",
          descriptor: "picture:pic_1",
          inUse: 0,
          createdAt: 1700000001,
        },
      ],
    },
  });
  mocks.submitConsent.mockResolvedValueOnce({ ok: true, redirect: REDIRECT });

  renderAt("/oauth/consent?request=sealed");
  await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
  await userEvent.click(await screen.findByRole("button", { name: "Select photo" }));
  expect(screen.getByText(/Uploaded photo/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(assign).toHaveBeenCalledWith(REDIRECT));
  expect(mocks.submitConsent).toHaveBeenCalledWith(
    "sealed",
    true,
    expect.objectContaining({
      new: expect.objectContaining({
        name: "Claude Code",
        picture: "picture:pic_1",
      }),
    }),
  );
});

test("Photos tab triggers sign-in dialog when picture library returns unauthenticated", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.fetchOAuthRequest.mockResolvedValue(REQUEST_VIEW);
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });
  mocks.listLibraryPictures.mockResolvedValueOnce({ ok: false, code: "unauthenticated" });

  renderAt("/oauth/consent?request=sealed");
  await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();
});

test("Deny sends approve: false and follows access_denied redirect", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [ACTIVE_AGENT] });
  const pending = deferred<{ ok: true; redirect: string }>();
  mocks.submitConsent.mockReturnValue(pending.promise);

  renderAt("/oauth/consent?request=sealed");
  const deny = await screen.findByRole("button", { name: "Deny" });
  deny.click();
  deny.click();

  expect(await screen.findByText("Declining Claude Code…")).toBeInTheDocument();
  expect(mocks.submitConsent).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ ok: true, redirect: DENIED }));
  expect(assign).toHaveBeenCalledWith(DENIED);
  expect(mocks.submitConsent).toHaveBeenCalledWith("sealed", false, undefined);
});

test("agent list failures: 401 returns to sign-in, other errors allow retry or create", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listAllAgents
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "unavailable" })
    .mockResolvedValueOnce({ ok: true, data: [ACTIVE_AGENT] });

  renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("dialog", { name: "dialog-login" });

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  expect(await screen.findByText(/Couldn't load your existing agents/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("radio", { name: /Coding Assistant/ })).toBeInTheDocument();
});

test("handles submit errors: recoverable keeps form, 401 re-signs in, terminal ends flow", async () => {
  mocks.fetchSession.mockResolvedValue(SESSION);
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [ACTIVE_AGENT] });
  mocks.submitConsent
    .mockResolvedValueOnce({ ok: false, code: "agent_not_found" })
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "consent_replayed" });

  renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("radio", { name: /Coding Assistant/ });

  // Recoverable error returns to ready state with inline alert
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("no longer available");

  // 401 returns to sign-in dialog
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  await screen.findByRole("dialog", { name: "dialog-login" });
  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await screen.findByRole("radio", { name: /Coding Assistant/ });

  // Terminal error transitions to error state and clears pending request
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("already used");
  expect(sessionStorage.getItem(PENDING)).toBeNull();
});

test("in-flight unmount does not update state after unmount", async () => {
  const req = deferred<actualOAuth.OAuthRequestView | null>();
  mocks.fetchOAuthRequest.mockReturnValue(req.promise);
  mocks.fetchSession.mockResolvedValue(SESSION);

  const first = renderAt("/oauth/consent?request=sealed");
  first.unmount();
  await act(async () => req.resolve(REQUEST_VIEW));

  // Unmount during loadAgents
  mocks.fetchOAuthRequest.mockResolvedValue(REQUEST_VIEW);
  const agentsReq = deferred<actualAgents.AgentResult<actualAgents.Agent[]>>();
  mocks.listAllAgents.mockReturnValue(agentsReq.promise);
  const second = renderAt("/oauth/consent?request=sealed");
  await screen.findByText("Loading your agents…");
  second.unmount();
  await act(async () => agentsReq.resolve({ ok: true, data: [] }));

  // Unmount during submitConsent
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [ACTIVE_AGENT] });
  const submitReq = deferred<actualOAuth.ConsentResult>();
  mocks.submitConsent.mockReturnValue(submitReq.promise);
  const third = renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("button", { name: "Approve" });
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  third.unmount();
  await act(async () => submitReq.resolve({ ok: true, redirect: REDIRECT }));
  expect(assign).not.toHaveBeenCalled();

  // Unmount during cancelSignedOut
  const sessionReq = deferred<null>();
  mocks.fetchSession.mockResolvedValueOnce(null).mockReturnValueOnce(sessionReq.promise);
  const fourth = renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("dialog");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  fourth.unmount();
  await act(async () => sessionReq.resolve(null));
});

test("staged photo upload failure during consent create surfaces error or prompts sign-in", async () => {
  mocks.fetchOAuthRequest.mockResolvedValue(REQUEST_VIEW);
  mocks.fetchSession.mockResolvedValue({ ...SESSION, userId: "u-1", orgId: "org-1" });
  mocks.listAllAgents.mockResolvedValue({ ok: true, data: [] });
  mocks.listLibraryPictures.mockResolvedValue({ ok: true, data: { pictures: [] } });
  let resolveUpload!: (
    v: actualPictureLibrary.PictureLibraryResult<actualPictureLibrary.LibraryPicture>,
  ) => void;
  mocks.uploadLibraryPicture
    .mockResolvedValueOnce({ ok: false, code: "picture_limit_reached" })
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockImplementationOnce(() => new Promise((r) => (resolveUpload = r)));

  const view = renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("button", { name: "Approve" });
  await userEvent.click(screen.getByRole("button", { name: "Customize" }));
  const fileInput = view.container.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(["png"], "a.png", { type: "image/png" });
  act(() => {
    const dt = new DataTransfer();
    dt.items.add(file);
    Object.defineProperty(fileInput, "files", { value: dt.files, configurable: true });
    fileInput.dispatchEvent(new Event("change", { bubbles: true }));
  });

  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/50-photo limit/);

  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await screen.findByRole("button", { name: "Approve" });
  await userEvent.click(screen.getByRole("button", { name: "Approve" }));
  view.unmount();
  resolveUpload({ ok: false, code: "unavailable" });
});

test("shows signed-in identity and supports switching accounts without detracting from consent", async () => {
  mocks.fetchOAuthRequest.mockResolvedValue(REQUEST_VIEW);
  mocks.fetchSession.mockResolvedValueOnce({ ...SESSION, picture: null }).mockResolvedValueOnce({
    userId: "u-2",
    orgId: "o-2",
    name: "Grace",
    email: "grace@example.com",
    emailVerified: true,
    picture: null,
  });
  mocks.listAllAgents
    .mockResolvedValueOnce({ ok: true, data: [ACTIVE_AGENT] })
    .mockResolvedValueOnce({ ok: true, data: [BARE_AGENT] });
  mocks.logout.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

  renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("button", { name: "Approve" });
  expect(screen.getByText("Ada")).toBeInTheDocument();

  // Logout failure keeps the user on the consent screen with an error alert.
  await userEvent.click(screen.getByRole("button", { name: "Switch account" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Couldn't sign out to switch accounts. Please try again.",
  );

  // Successful logout opens sign-in; signing in as Grace reloads identity and agents.
  await userEvent.click(screen.getByRole("button", { name: "Switch account" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  await screen.findByText("Grace");
  expect(screen.getByText("Minimal Bot")).toBeInTheDocument();
});

test("switch account guards unmount during logout", async () => {
  mocks.fetchOAuthRequest.mockResolvedValue(REQUEST_VIEW);
  mocks.fetchSession.mockResolvedValueOnce({ ...SESSION, name: null, email: null, picture: null });
  mocks.listAllAgents.mockResolvedValueOnce({ ok: true, data: [ACTIVE_AGENT] });
  const pendingLogout = deferred<boolean>();
  mocks.logout.mockReturnValueOnce(pendingLogout.promise);

  const view = renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("button", { name: "Approve" });
  expect(screen.getByText("Signed in")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Switch account" }));
  expect(screen.getByRole("button", { name: "Switching…" })).toBeDisabled();
  view.unmount();
  await act(async () => pendingLogout.resolve(true));

  // Unmount while refreshing session after sign-in.
  const pendingSession = deferred<SessionInfo | null>();
  mocks.fetchSession.mockResolvedValueOnce(null).mockReturnValueOnce(pendingSession.promise);
  mocks.listAllAgents.mockResolvedValueOnce({ ok: true, data: [] });
  const second = renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("dialog", { name: "dialog-login" });
  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  second.unmount();
  await act(async () => pendingSession.resolve(SESSION));

  // If fetchSession returns null after sign-in, return to sign-in without loading agents.
  mocks.fetchSession.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  renderAt("/oauth/consent?request=sealed");
  await screen.findByRole("dialog", { name: "dialog-login" });
  await userEvent.click(screen.getByRole("button", { name: "finish sign-in" }));
  expect(await screen.findByRole("dialog", { name: "dialog-login" })).toBeInTheDocument();
});
