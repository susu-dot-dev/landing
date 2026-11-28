import { afterEach, beforeEach, expect, rs, test } from "@rstest/core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import type { MapController, MapOptions } from "@/canvas";
import { PALETTE_STORAGE_KEY } from "@/components/landing/InkStage";
import type { ApiKey, CreatedApiKey } from "@/lib/keys";
import { ProfileMap } from "./ProfileMap";

const mocks = rs.hoisted(() => ({
  createKey: rs.fn(),
  renameKey: rs.fn(),
  revokeKey: rs.fn(),
}));

rs.mock("@/lib/keys", () => ({
  DEFAULT_KEY_LIFETIME_DAYS: 90,
  DEFAULT_KEY_SCOPE: "default:user",
  DEFAULT_KEY_SCOPE_PRESET: "standard",
  KEY_SCOPE_PRESETS: [
    {
      id: "standard",
      label: "Standard",
      description: "Default user access.",
      scopes: ["default:user"],
    },
    {
      id: "read_only",
      label: "Read-only",
      description: "Read-only access.",
      scopes: ["key:read"],
    },
    {
      id: "admin",
      label: "Admin",
      description: "Full admin access.",
      scopes: ["default:admin"],
    },
  ],
  USER_KEY_SCOPES: [{ id: "key:read", label: "Read API keys", description: "List API keys." }],
  ADMIN_KEY_SCOPES: [
    { id: "invitation:read", label: "Read invitations", description: "List invitations." },
  ],
  KEY_ERROR_MESSAGES: {
    unauthenticated: "Your session ended. Sign in again to manage API keys.",
    key_not_found: "That API key could not be found.",
    key_limit_reached: "Limit reached.",
    key_inactive: "Inactive.",
    key_issue_failed: "Issue failed.",
    invalid_key_name: "Invalid name.",
    invalid_key_lifetime: "Invalid lifetime.",
    invalid_scope: "Invalid scope.",
    unavailable: "Unavailable.",
    network: "Network.",
    unknown: "Unknown.",
  },
  isValidKeyName: (name: string) => name.trim().length > 0 && name.trim().length <= 256,
  createKey: mocks.createKey,
  renameKey: mocks.renameKey,
  revokeKey: mocks.revokeKey,
}));

function makeKey(overrides: Partial<ApiKey> = {}): ApiKey {
  return {
    id: "key-1",
    name: "Laptop CLI",
    scopes: ["default:user"],
    status: "active",
    expiresAt: 1800000000,
    createdAt: 1700000000,
    ...overrides,
  };
}

function makeFakeMap(): MapController & {
  setReducedMotion: ReturnType<typeof rs.fn>;
  resize: ReturnType<typeof rs.fn>;
  dispose: ReturnType<typeof rs.fn>;
} {
  return {
    setPalette: rs.fn(),
    setReducedMotion: rs.fn(),
    resize: rs.fn(() => true),
    dispose: rs.fn(),
  };
}

let mediaListeners: Array<(event: MediaQueryListEvent) => void> = [];

beforeEach(() => {
  mocks.createKey.mockReset();
  mocks.renameKey.mockReset();
  mocks.revokeKey.mockReset();
  window.sessionStorage.clear();
  mediaListeners = [];

  window.matchMedia = rs.fn().mockImplementation(() => ({
    matches: false,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) => {
      mediaListeners.push(fn);
    },
    removeEventListener: (_type: string, fn: (event: MediaQueryListEvent) => void) => {
      mediaListeners = mediaListeners.filter((item) => item !== fn);
    },
  })) as unknown as typeof window.matchMedia;
});

afterEach(() => {
  rs.useRealTimers();
});

test("renders map stage with top bar, Susu Harbor pin, active keys, and back link", () => {
  const fakeMap = makeFakeMap();
  const createMap = rs.fn((_canvas: HTMLCanvasElement, _opts: MapOptions) => fakeMap);
  const keys = [
    makeKey({ id: "k1", name: "CLI Key", scopes: ["default:user"] }),
    makeKey({ id: "k2", name: "Multi Scope", scopes: ["key:read", "agent:read"] }),
    makeKey({ id: "k3", name: "Old Key", status: "revoked", revokedAt: 1750000000 }),
  ];

  render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={keys}
        initialPalette="sumi"
        createMap={createMap}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(createMap).toHaveBeenCalledTimes(1);
  expect(fakeMap.resize).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("link", { name: /Back to app\.susu\.dev/ })).toHaveAttribute(
    "href",
    expect.stringMatching(/^https?:\/\//),
  );
  expect(screen.getByRole("button", { name: "Ada profile at Susu Harbor" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /CLI Key/ })).toBeInTheDocument();
  expect(screen.getByText("1 scope")).toBeInTheDocument();
  expect(screen.getByText("2 scopes")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Old Key/ })).not.toBeInTheDocument();
});

test("uses default InkMap factory and shows clickable empty-state CTA that opens CreateKeyDialog", async () => {
  const { unmount } = render(
    <MemoryRouter>
      <ProfileMap
        userName={null}
        keys={[]}
        initialPalette="twilight"
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(
    screen.getByRole("button", { name: "Account profile at Susu Harbor" }),
  ).toBeInTheDocument();
  const emptyCta = screen.getByRole("button", { name: /Create your first API key/ });
  await userEvent.click(emptyCta);
  expect(screen.getByRole("dialog", { name: "Create API key" })).toBeInTheDocument();
  unmount();
});

test("delays loading pill until map draw-in finishes, and supports signed_out and error overlays", async () => {
  let drawComplete: (() => void) | undefined;
  const createMap = rs.fn((_canvas: HTMLCanvasElement, opts: MapOptions) => {
    drawComplete = opts.onDrawComplete;
    return makeFakeMap();
  });

  const onRetry = rs.fn();
  const onOpenSignIn = rs.fn();
  const onOpenRegister = rs.fn();

  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap
        status="loading"
        userName={null}
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onRetry={onRetry}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={onOpenRegister}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  // During initial map draw-in animation, no loading spinner interrupts the canvas
  expect(screen.queryByText("Loading your API keys…")).not.toBeInTheDocument();

  // Once the draw-in completes while still loading, the quiet bottom pill appears
  act(() => drawComplete?.());
  expect(screen.getByText("Loading your API keys…")).toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <ProfileMap
        status="signed_out"
        userName={null}
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onRetry={onRetry}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={onOpenRegister}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await userEvent.click(
    screen.getByRole("button", { name: "Have an invitation? Create an account" }),
  );
  expect(onOpenSignIn).toHaveBeenCalledTimes(1);
  expect(onOpenRegister).toHaveBeenCalledTimes(1);

  rerender(
    <MemoryRouter>
      <ProfileMap
        status="error"
        errorMessage="Can't reach the server."
        userName={null}
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onRetry={onRetry}
        onOpenSignIn={onOpenSignIn}
        onOpenRegister={onOpenRegister}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server.");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

test("responds to reduced-motion changes and debounced window resizes", () => {
  rs.useFakeTimers();
  const fakeMap = makeFakeMap();
  const createMap = rs.fn(() => fakeMap);

  const { unmount } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[]}
        initialPalette="sumi"
        createMap={createMap}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  act(() => {
    for (const listener of mediaListeners) {
      listener({ matches: true } as MediaQueryListEvent);
    }
  });
  expect(fakeMap.setReducedMotion).toHaveBeenCalledWith(true);

  act(() => {
    window.dispatchEvent(new Event("resize"));
    window.dispatchEvent(new Event("resize"));
    rs.advanceTimersByTime(400);
  });
  expect(fakeMap.resize).toHaveBeenCalledTimes(2);

  act(() => {
    window.dispatchEvent(new Event("resize"));
  });
  unmount();
  expect(fakeMap.dispose).toHaveBeenCalledTimes(1);
});

test("clicking bare background cycles palette and handles sessionStorage errors", async () => {
  const fakeMap = makeFakeMap();
  const createMap = rs.fn(() => fakeMap);

  const { container } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[makeKey()]}
        initialPalette="sumi"
        createMap={createMap}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  const stage = container.querySelector(".profile-stage") as HTMLElement;
  expect(stage).toHaveAttribute("data-palette", "sumi");

  await userEvent.click(screen.getByRole("button", { name: /Laptop CLI/ }));
  expect(stage).toHaveAttribute("data-palette", "sumi");

  fireEvent.click(stage);
  expect(stage).toHaveAttribute("data-palette", "twilight");
  expect(window.sessionStorage.getItem(PALETTE_STORAGE_KEY)).toBe("twilight");

  const setItemSpy = rs.spyOn(window.sessionStorage, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  fireEvent.click(stage);
  expect(stage).toHaveAttribute("data-palette", "nocturne");
  setItemSpy.mockRestore();
});

test("toggles API Keys, Show inactive, Agents, and Organizations layers and clears stale inspector", async () => {
  const keys = [
    makeKey({ id: "k-active", name: "Active Key" }),
    makeKey({ id: "k-revoked", name: "Revoked Key", status: "revoked", revokedAt: 1750000000 }),
    makeKey({ id: "k-expired", name: "Expired Key", status: "expired" }),
  ];

  render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={keys}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Ada profile at Susu Harbor" }));
  expect(screen.getByText("Account · Susu Harbor")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close details" }));
  expect(screen.queryByText("Account · Susu Harbor")).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Show inactive" }));
  expect(screen.getByRole("button", { name: /Revoked Key/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Expired Key/ })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Revoked Key/ }));
  expect(screen.getByRole("button", { name: "Close key details" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /API Keys/ }));
  expect(screen.queryByRole("button", { name: "Close key details" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /API Keys/ }));
  await userEvent.click(screen.getByRole("button", { name: /Active Key/ }));
  await userEvent.click(screen.getByRole("button", { name: "Close key details" }));
  expect(screen.queryByRole("button", { name: "Close key details" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: /Agents/ }));
  await userEvent.click(screen.getByRole("button", { name: /Research Agent/ }));
  expect(screen.getByText("Agent · Coming soon")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /Agents/ }));
  expect(screen.queryByText("Agent · Coming soon")).not.toBeInTheDocument();

  const mapRegion = screen.getByRole("region", { name: "Profile map" });
  const layerGroup = screen.getByRole("group", { name: "Map layers" });
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organizations/ }));
  await userEvent.click(within(mapRegion).getByRole("button", { name: /Organizations/ }));
  expect(screen.getByText("Organization · Coming soon")).toBeInTheDocument();
  await userEvent.click(within(layerGroup).getByRole("button", { name: /Organizations/ }));
  expect(screen.queryByText("Organization · Coming soon")).not.toBeInTheDocument();
});

test("clickable Show inactive keys, New API key, and attached account logout dropdown work", async () => {
  const onLogout = rs.fn();
  const { container } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[makeKey({ name: "Expired Key", status: "expired" })]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={onLogout}
      />
    </MemoryRouter>,
  );

  // Account button in top bar opens attached dropdown with Log out, and outside click closes it
  const accountBtn = screen.getByRole("button", { name: "Ada" });
  await userEvent.click(accountBtn);
  expect(screen.getByRole("menuitem", { name: "Log out" })).toBeInTheDocument();

  fireEvent.click(container.querySelector(".profile-stage") as HTMLElement);
  expect(screen.queryByRole("menuitem", { name: "Log out" })).not.toBeInTheDocument();

  // Clicking Log out calls onLogout and closes menu
  await userEvent.click(accountBtn);
  await userEvent.click(screen.getByRole("menuitem", { name: "Log out" }));
  expect(onLogout).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("menuitem", { name: "Log out" })).not.toBeInTheDocument();

  // New API key button next to Show inactive keys opens CreateKeyDialog
  await userEvent.click(screen.getByRole("button", { name: "+ New API key" }));
  expect(screen.getByRole("dialog", { name: "Create API key" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close create API key dialog" }));

  await userEvent.click(screen.getByRole("button", { name: /Show inactive keys/ }));
  expect(screen.getByRole("button", { name: /Expired Key/ })).toBeInTheDocument();
});

test("creating a key via the map + New API key pin calls onKeyCreated and selects the new pin", async () => {
  const created: CreatedApiKey = {
    ...makeKey({ id: "new-1", name: "Build Runner" }),
    token: "susu_key_secret",
  };
  mocks.createKey.mockResolvedValue({ ok: true, data: created });
  const onKeyCreated = rs.fn();

  const { container } = render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={[makeKey({ id: "existing-1", name: "Existing Key" })]}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={onKeyCreated}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(container.querySelectorAll(".profile-soot-sprite").length).toBeGreaterThanOrEqual(4);
  await userEvent.click(screen.getByRole("button", { name: "+ New API key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Build Runner");
  await userEvent.click(
    screen.getByRole("dialog").querySelector("button[type='submit']") as HTMLButtonElement,
  );

  expect(onKeyCreated).toHaveBeenCalledWith(created);
  await userEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /API Keys/ })).toHaveAttribute("aria-pressed", "true");
});

test("closes the create dialog and discards the secret token when the session ends", async () => {
  const created: CreatedApiKey = {
    ...makeKey({ id: "new-1", name: "Build Runner" }),
    token: "susu_key_secret",
  };
  mocks.createKey.mockResolvedValue({ ok: true, data: created });

  const props = {
    userName: "Ada",
    keys: [makeKey({ id: "existing-1", name: "Existing Key" })],
    initialPalette: "sumi" as const,
    createMap: () => makeFakeMap(),
    onKeyCreated: rs.fn(),
    onKeyUpdated: rs.fn(),
    onUnauthenticated: rs.fn(),
    onLogout: rs.fn(),
  };

  const { rerender } = render(
    <MemoryRouter>
      <ProfileMap {...props} status="ready" />
    </MemoryRouter>,
  );

  await userEvent.click(screen.getByRole("button", { name: "+ New API key" }));
  await userEvent.type(screen.getByLabelText("Key name"), "Build Runner");
  await userEvent.click(
    screen.getByRole("dialog").querySelector("button[type='submit']") as HTMLButtonElement,
  );
  expect(screen.getByText("susu_key_secret")).toBeInTheDocument();

  rerender(
    <MemoryRouter>
      <ProfileMap {...props} status="signed_out" />
    </MemoryRouter>,
  );

  expect(screen.queryByText("susu_key_secret")).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog", { name: "API key created" })).not.toBeInTheDocument();
});

test("renders a pin for every key even when there are more keys than map land slots", () => {
  const manyKeys = Array.from({ length: 120 }, (_, i) =>
    makeKey({ id: `key-${i}`, name: `Bulk Key ${i}` }),
  );

  render(
    <MemoryRouter>
      <ProfileMap
        userName="Ada"
        keys={manyKeys}
        initialPalette="sumi"
        createMap={() => makeFakeMap()}
        onKeyCreated={rs.fn()}
        onKeyUpdated={rs.fn()}
        onUnauthenticated={rs.fn()}
        onLogout={rs.fn()}
      />
    </MemoryRouter>,
  );

  expect(screen.getAllByRole("button", { name: /Bulk Key \d+/ })).toHaveLength(120);
});
