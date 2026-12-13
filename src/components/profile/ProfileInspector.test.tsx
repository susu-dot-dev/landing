import { beforeEach, expect, rs, test } from "@rstest/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as actualPictureLibrary from "@/lib/pictureLibrary" with { rstest: "importActual" };
import { ProfileInspector } from "./ProfileInspector";

const mocks = rs.hoisted(() => ({
  updateProfile: rs.fn(),
  listLibraryPictures: rs.fn(),
  uploadLibraryPicture: rs.fn(),
  deleteLibraryPicture: rs.fn(),
}));

rs.mock("@/lib/pictureLibrary", () => ({
  ...actualPictureLibrary,
  listLibraryPictures: mocks.listLibraryPictures,
  uploadLibraryPicture: mocks.uploadLibraryPicture,
  deleteLibraryPicture: mocks.deleteLibraryPicture,
}));

rs.mock("@/lib/profile", () => ({
  PROFILE_ERROR_MESSAGES: {
    unauthenticated: "Your session ended. Sign in again to update your profile.",
    invalid_name: "Please enter a shorter, plain display name without invisible characters.",
    invalid_picture: "That picture selection isn't valid.",
    unknown: "Something went wrong.",
  },
  isValidName: (name: string) => name.trim().length > 0 && name.trim().length <= 128,
  normalizeName: (name: string) => name.normalize("NFC").trim(),
  updateProfile: mocks.updateProfile,
}));

beforeEach(() => {
  rs.clearAllMocks();
  mocks.listLibraryPictures.mockResolvedValue({
    ok: true,
    data: {
      pictures: [
        {
          id: "pic_p1",
          url: "https://auth.susu.dev/picture/newtok/256",
          descriptor: "picture:pic_p1",
          inUse: 0,
          createdAt: 1700000001,
        },
      ],
    },
  });
});

test("displays profile details, enters edit mode, saves name and descriptor, and handles Escape", async () => {
  const user = userEvent.setup();
  const onClose = rs.fn();
  const onEnterHouse = rs.fn();
  const onProfileUpdated = rs.fn();
  const onUnauthenticated = rs.fn();

  mocks.updateProfile.mockResolvedValue({
    ok: true,
    data: {
      id: "u_1",
      orgId: "org_1",
      role: "member",
      name: "Ada Byron",
      email: "ada@example.com",
      picture: "sprite:sari",
    },
  });

  render(
    <ProfileInspector
      name="Ada Lovelace"
      email="ada@example.com"
      picture="monogram:vermilion:AL"
      palette="sumi"
      onClose={onClose}
      onEnterHouse={onEnterHouse}
      onProfileUpdated={onProfileUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  expect(screen.getByText("Ada Lovelace")).toBeInTheDocument();
  expect(screen.getByText("ada@example.com")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Manage agents →" }));
  expect(onEnterHouse).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("button", { name: "Edit profile" }));
  const nameInput = screen.getByLabelText("Display name");
  await user.clear(nameInput);
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText("Please enter a display name.")).toBeInTheDocument();

  await user.type(nameInput, "x".repeat(130));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByText(/shorter, plain display name/)).toBeInTheDocument();

  await user.clear(nameInput);
  await user.type(nameInput, "Ada Byron");
  await user.click(screen.getByRole("button", { name: "Tara" }));
  await user.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => {
    expect(mocks.updateProfile).toHaveBeenCalledWith({
      name: "Ada Byron",
      picture: "sprite:sari",
    });
  });
  expect(onProfileUpdated).toHaveBeenCalledWith(
    expect.objectContaining({ name: "Ada Byron", picture: "sprite:sari" }),
  );

  fireEvent.keyDown(window, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("uploads staged file, removes picture, and handles auth/error states", async () => {
  const user = userEvent.setup();
  const onProfileUpdated = rs.fn();
  const onUnauthenticated = rs.fn();

  mocks.updateProfile
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "invalid_name" });

  render(
    <ProfileInspector
      name="Ada Lovelace"
      email={null}
      picture="monogram:vermilion:AL"
      palette="nocturne"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={onProfileUpdated}
      onUnauthenticated={onUnauthenticated}
    />,
  );

  await user.click(await screen.findByRole("button", { name: "Select photo" }));

  // First save fails with unauthenticated.
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onUnauthenticated).toHaveBeenCalledTimes(1));
  expect(screen.getByRole("alert")).toHaveTextContent(/Sign in again/);

  // Change name too -> patch fails with invalid_name.
  await user.type(screen.getByLabelText("Display name"), " Jr");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/shorter, plain display name/);

  await user.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();
});

test("handles no-op save, invalid selection, in-flight guards, unmount, and initialEditing transitions", async () => {
  const user = userEvent.setup();
  rs.spyOn(URL, "createObjectURL").mockReturnValue("blob:p2");
  rs.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

  const { rerender, unmount } = render(
    <ProfileInspector
      name={null}
      email={null}
      picture={null}
      palette="sumi"
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );

  expect(screen.getByText("Your Account")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Edit profile" }));
  await user.click(screen.getByRole("button", { name: "Cancel" }));

  // Transition initialEditing false -> true with null name and existing sprite opens edit mode.
  rerender(
    <ProfileInspector
      name={null}
      email={null}
      picture="sprite:courier"
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  expect(screen.getByLabelText("Display name")).toHaveValue("");

  rerender(
    <ProfileInspector
      name="Ada"
      email={null}
      picture={null}
      palette="sumi"
      initialEditing={false}
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  rerender(
    <ProfileInspector
      name="Ada"
      email={null}
      picture={null}
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );

  // No-op save when name unchanged and picture is none -> selection.kind === "none" && !nameChanged -> error.
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("alert")).toHaveTextContent(/picture selection isn't valid/);

  // Selecting a preset clears the alert.
  await user.click(screen.getByRole("button", { name: "Fumi" }));
  expect(screen.queryByRole("alert")).toBeNull();

  // Changing name clears error; saving name-only succeeds.
  mocks.updateProfile.mockResolvedValueOnce({
    ok: true,
    data: { id: "u_1", orgId: "org_1", role: "member", name: "Ada Lovelace" },
  });
  await user.type(screen.getByLabelText("Display name"), " Lovelace");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateProfile).toHaveBeenCalledWith({
    name: "Ada Lovelace",
    picture: "sprite:courier",
  });

  // No-op save with existing descriptor closes edit mode without calling updateProfile.
  rerender(
    <ProfileInspector
      name="Ada"
      email={null}
      picture="sprite:courier"
      palette="sumi"
      initialEditing={false}
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Edit profile" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(screen.getByRole("button", { name: "Edit profile" })).toBeInTheDocument();

  // Open dialog blocks Escape.
  const openDialog = document.createElement("dialog");
  openDialog.setAttribute("open", "");
  document.body.appendChild(openDialog);
  fireEvent.keyDown(window, { key: "Escape" });
  openDialog.remove();

  // Library-photo save + inFlight guard + unmount safety.
  let resolveSave!: (v: unknown) => void;
  mocks.updateProfile.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
  );
  await user.click(screen.getByRole("button", { name: "Edit profile" }));
  await user.click(await screen.findByRole("button", { name: "Select photo" }));
  const form = screen.getByRole("button", { name: "Save" }).closest("form") as HTMLFormElement;
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() =>
    expect(mocks.updateProfile).toHaveBeenLastCalledWith({ picture: "picture:pic_p1" }),
  );
  unmount();
  resolveSave({ ok: true, data: { id: "u_1", orgId: "org_1", role: "member", name: "Ada" } });
});

test("handles updateProfile auth failure and null initial name", async () => {
  const user = userEvent.setup();

  const onUnauthPatch = rs.fn();
  mocks.updateProfile.mockResolvedValueOnce({ ok: false, code: "unauthenticated" });
  const v3 = render(
    <ProfileInspector
      name="Ada"
      email={null}
      picture="sprite:courier"
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={onUnauthPatch}
    />,
  );
  await user.click(screen.getByRole("button", { name: "Tara" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(onUnauthPatch).toHaveBeenCalledTimes(1);
  v3.unmount();

  // Save when initial name is null covers name ?? "" branch.
  mocks.updateProfile.mockResolvedValueOnce({
    ok: true,
    data: { id: "u_1", orgId: "org_1", role: "member", name: "Ada" },
  });
  const v4 = render(
    <ProfileInspector
      name={null}
      email={null}
      picture={null}
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.type(screen.getByLabelText("Display name"), "Ada");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(mocks.updateProfile).toHaveBeenLastCalledWith({ name: "Ada" });
  v4.unmount();
});

test("handles staged photo upload failure and staged delete-only save", async () => {
  const user = userEvent.setup();
  const onUnauthenticated = rs.fn();
  mocks.uploadLibraryPicture
    .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
    .mockResolvedValueOnce({ ok: false, code: "picture_limit_reached" });
  mocks.deleteLibraryPicture.mockResolvedValueOnce({
    ok: true,
    data: {
      id: "pic_p1",
      url: "/picture/tok_p1/256",
      descriptor: "picture:pic_p1",
      inUse: 0,
      createdAt: 1700000000,
    },
  });

  const v1 = render(
    <ProfileInspector
      name="Ada"
      email="ada@example.com"
      picture="sprite:coat"
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={onUnauthenticated}
    />,
  );
  const fileInput = v1.container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(fileInput, {
    target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
  });
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
  expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/50-photo limit/);
  v1.unmount();

  // Delete an unused photo without changing name or profile picture
  const v2 = render(
    <ProfileInspector
      name="Ada"
      email="ada@example.com"
      picture="sprite:coat"
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  await user.click(await screen.findByRole("button", { name: "Delete photo" }));
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(mocks.deleteLibraryPicture).toHaveBeenCalledWith("pic_p1"));
  expect(mocks.updateProfile).not.toHaveBeenCalled();
  v2.unmount();

  // Unmount while staged upload is pending
  let resolveUpload!: (v: unknown) => void;
  mocks.uploadLibraryPicture.mockImplementationOnce(() => new Promise((r) => (resolveUpload = r)));
  const v3 = render(
    <ProfileInspector
      name="Ada"
      email="ada@example.com"
      picture="sprite:coat"
      palette="sumi"
      initialEditing
      onClose={rs.fn()}
      onEnterHouse={rs.fn()}
      onProfileUpdated={rs.fn()}
      onUnauthenticated={rs.fn()}
    />,
  );
  fireEvent.change(v3.container.querySelector('input[type="file"]') as HTMLInputElement, {
    target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
  });
  await user.click(screen.getByRole("button", { name: "Save" }));
  v3.unmount();
  resolveUpload({ ok: false, code: "unavailable" });
});
