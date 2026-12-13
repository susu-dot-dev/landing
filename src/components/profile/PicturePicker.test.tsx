import { afterEach, beforeEach, describe, expect, rs, test } from "@rstest/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as actualPictureLibrary from "@/lib/pictureLibrary" with { rstest: "importActual" };
import type { LibraryPicture } from "@/lib/pictureLibrary";
import {
  describePictureSelection,
  PicturePicker,
  type PictureSelection,
  shufflePictureSelection,
} from "./PicturePicker";

const mocks = rs.hoisted(() => ({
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

const PIC_1: LibraryPicture = {
  id: "pic_1",
  url: "https://auth.susu.dev/picture/tok1/256",
  descriptor: "picture:pic_1",
  inUse: 0,
  createdAt: 1700000001,
};

const PIC_2: LibraryPicture = {
  id: "pic_2",
  url: "https://auth.susu.dev/picture/tok2/256",
  descriptor: "picture:pic_2",
  inUse: 2,
  createdAt: 1700000002,
};

beforeEach(() => {
  mocks.listLibraryPictures.mockReset().mockResolvedValue({ ok: true, data: { pictures: [] } });
  mocks.uploadLibraryPicture.mockReset();
  mocks.deleteLibraryPicture.mockReset();
});

afterEach(() => {
  cleanup();
});

describe("PicturePicker", () => {
  test("selects presets and expands inline Initials editor without tabs", async () => {
    const user = userEvent.setup();
    const selections: PictureSelection[] = [];

    render(
      <PicturePicker
        initialPicture="sprite:courier"
        palette="sumi"
        nameHint="Ada Lovelace"
        onSelectionChange={(sel) => selections.push(sel)}
      />,
    );

    expect(screen.getByText("Your photos")).toBeInTheDocument();
    expect(screen.getByText("Presets")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Initials/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Kuro" }));
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "sprite:blazer" });

    // Selecting Initials reveals inline input + color swatches
    await user.click(screen.getByRole("button", { name: "Initials" }));
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "monogram:vermilion:AL" });

    const input = screen.getByLabelText(/Initials/);
    await user.clear(input);
    expect(selections.at(-1)).toEqual({ kind: "none" });
    expect(screen.getByText(/Enter 1 to 3 letters or numbers/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Indigo" }));
    expect(selections.at(-1)).toEqual({ kind: "none" });

    await user.type(input, "AK");
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "monogram:indigo:AK" });

    // Picking a sprite hides the inline initials editor
    await user.click(screen.getByRole("button", { name: "Fumi" }));
    expect(screen.queryByLabelText(/Initials/)).toBeNull();
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "sprite:courier" });

    // Clicking Initials again restores existing text; clearing and re-clicking suggests from nameHint
    await user.click(screen.getByRole("button", { name: "Initials" }));
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "monogram:indigo:AK" });
    await user.clear(screen.getByLabelText(/Initials/));
    await user.click(screen.getByRole("button", { name: "Fumi" }));
    await user.click(screen.getByRole("button", { name: "Initials" }));
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "monogram:indigo:AL" });
  });

  test("Your photos section handles load error, empty upload, reuse, and delete", async () => {
    const user = userEvent.setup();
    const selections: PictureSelection[] = [];
    const onUnauthenticated = rs.fn();

    mocks.listLibraryPictures
      .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
      .mockResolvedValueOnce({ ok: true, data: { pictures: [] } });

    render(
      <PicturePicker
        initialPicture="monogram:moss:AB"
        palette="twilight"
        onSelectionChange={(sel) => selections.push(sel)}
        onUnauthenticated={onUnauthenticated}
      />,
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
    expect(onUnauthenticated).toHaveBeenCalledTimes(1);

    // Retry -> empty library
    await user.click(screen.getByRole("button", { name: "Try again" }));
    const dropzone = await screen.findByRole("button", { name: /Upload photo/ });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const clickSpy = rs.spyOn(fileInput, "click");
    await user.click(dropzone);
    expect(clickSpy).toHaveBeenCalled();

    // Empty change event is a no-op
    fireEvent.change(fileInput, { target: { files: [] } });

    // Invalid file type rejected client-side
    fireEvent.change(fileInput, {
      target: { files: [new File(["x"], "bad.gif", { type: "image/gif" })] },
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/PNG, JPEG, or WebP/);

    // Server upload error (unauthenticated)
    mocks.uploadLibraryPicture.mockResolvedValueOnce({ ok: false, code: "unauthenticated" });
    fireEvent.change(fileInput, {
      target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);
    expect(onUnauthenticated).toHaveBeenCalledTimes(2);

    // Server upload success prepends and selects new photo
    mocks.uploadLibraryPicture.mockResolvedValueOnce({ ok: true, data: PIC_1 });
    fireEvent.change(fileInput, {
      target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
    });
    await waitFor(() =>
      expect(selections.at(-1)).toEqual({
        kind: "descriptor",
        value: PIC_1.descriptor,
        previewUrl: PIC_1.url,
      }),
    );

    // Click upload tile in populated grid
    const uploadTile = screen.getByRole("button", { name: /Upload/ });
    await user.click(uploadTile);
    expect(clickSpy).toHaveBeenCalledTimes(2);

    // Delete fails with unauthenticated, then succeeds and clears active photo selection
    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: false, code: "unauthenticated" });
    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);

    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: true, data: PIC_1 });
    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    await waitFor(() => expect(selections.at(-1)).toEqual({ kind: "none" }));
  });

  test("highlights existing upload URL, supports pagination, in-use badge, delete while preset active, and limit", async () => {
    const user = userEvent.setup();
    const selections: PictureSelection[] = [];
    const onUnauthenticated = rs.fn();

    mocks.listLibraryPictures
      .mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_2, PIC_1], next: "cur_2" } })
      .mockResolvedValueOnce({ ok: false, code: "unauthenticated" })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          pictures: Array.from({ length: 49 }, (_, i) => ({
            ...PIC_1,
            id: `pic_extra_${i}`,
            descriptor: `picture:pic_extra_${i}`,
          })),
        },
      });

    render(
      <PicturePicker
        initialPicture="/picture/tok2/256"
        palette="sumi"
        onSelectionChange={(sel) => selections.push(sel)}
        onUnauthenticated={onUnauthenticated}
      />,
    );

    expect(await screen.findByText("In use")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Selected photo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Delete PIC_1 while PIC_2 is selected (selectedPhoto.id !== item.id)
    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: true, data: PIC_1 });
    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    await waitFor(() => expect(mocks.deleteLibraryPicture).toHaveBeenCalledWith("pic_1"));

    // Load more fails once, then loads remaining to hit 50-photo limit
    await user.click(screen.getByRole("button", { name: "Load more photos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);

    await user.click(screen.getByRole("button", { name: "Load more photos" }));
    expect(await screen.findByText(/50 \/ 50 photos/)).toBeInTheDocument();

    // Select a photo, switch to Fumi preset, then delete that photo (covers activeKind !== "photo")
    await user.click(screen.getAllByRole("button", { name: "Select photo" })[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Fumi" }));
    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: true, data: PIC_1 });
    await user.click(screen.getAllByRole("button", { name: "Delete photo" })[0] as HTMLElement);
    await waitFor(() => expect(mocks.deleteLibraryPicture).toHaveBeenCalledTimes(2));
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "sprite:courier" });
  });

  test("handles non-unauth errors, null initialPicture, and unmounts cleanly while requests are pending", async () => {
    const user = userEvent.setup();

    mocks.listLibraryPictures
      .mockResolvedValueOnce({ ok: false, code: "unavailable" })
      .mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1], next: "cur_2" } })
      .mockResolvedValueOnce({ ok: false, code: "unavailable" });
    mocks.uploadLibraryPicture.mockResolvedValueOnce({ ok: false, code: "picture_limit_reached" });
    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: false, code: "picture_in_use" });

    const v1 = render(
      <PicturePicker initialPicture={null} palette="sumi" onSelectionChange={rs.fn()} />,
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't available/i);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(await screen.findByRole("button", { name: "Load more photos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't available/i);

    const fileInput = v1.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/50-photo limit/);

    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/currently in use/);
    v1.unmount();

    // Unmount while list, loadMore, upload, and delete are pending
    let resolveList!: (v: unknown) => void;
    mocks.listLibraryPictures.mockImplementationOnce(() => new Promise((r) => (resolveList = r)));
    const v2 = render(
      <PicturePicker
        initialPicture="/picture/tok1/256"
        palette="sumi"
        onSelectionChange={rs.fn()}
      />,
    );
    v2.unmount();
    resolveList({ ok: true, data: { pictures: [] } });

    let resolveMore!: (v: unknown) => void;
    mocks.listLibraryPictures
      .mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1], next: "cur_2" } })
      .mockImplementationOnce(() => new Promise((r) => (resolveMore = r)));
    const v3 = render(
      <PicturePicker
        initialPicture="/picture/tok1/256"
        palette="sumi"
        onSelectionChange={rs.fn()}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Load more photos" }));
    v3.unmount();
    resolveMore({ ok: true, data: { pictures: [] } });

    let resolveUpload!: (v: unknown) => void;
    mocks.listLibraryPictures.mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1] } });
    mocks.uploadLibraryPicture.mockImplementationOnce(
      () => new Promise((r) => (resolveUpload = r)),
    );
    const v4 = render(
      <PicturePicker
        initialPicture="/picture/tok1/256"
        palette="sumi"
        onSelectionChange={rs.fn()}
      />,
    );
    await screen.findByRole("button", { name: "Selected photo" });
    fireEvent.change(v4.container.querySelector('input[type="file"]') as HTMLInputElement, {
      target: { files: [new File(["png"], "a.png", { type: "image/png" })] },
    });
    v4.unmount();
    resolveUpload({ ok: true, data: PIC_2 });

    let resolveDelete!: (v: unknown) => void;
    mocks.listLibraryPictures.mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1] } });
    mocks.deleteLibraryPicture.mockImplementationOnce(
      () => new Promise((r) => (resolveDelete = r)),
    );
    const v5 = render(
      <PicturePicker
        initialPicture="/picture/tok1/256"
        palette="sumi"
        onSelectionChange={rs.fn()}
      />,
    );
    await user.click(await screen.findByRole("button", { name: "Delete photo" }));
    v5.unmount();
    resolveDelete({ ok: true, data: PIC_1 });

    // Initial upload URL not present on the first page leaves no photo selected.
    mocks.listLibraryPictures.mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1] } });
    render(
      <PicturePicker
        initialPicture="/picture/missing/256"
        palette="sumi"
        onSelectionChange={rs.fn()}
      />,
    );
    expect(await screen.findByRole("button", { name: "Select photo" })).toBeInTheDocument();
  });

  test("describePictureSelection and shufflePictureSelection cover all selection kinds", () => {
    expect(describePictureSelection({ kind: "descriptor", value: "sprite:courier" })).toEqual({
      title: "Fumi",
      subtitle: "Preset",
    });
    expect(describePictureSelection({ kind: "descriptor", value: "monogram:indigo:CC" })).toEqual({
      title: "CC",
      subtitle: "Indigo initials",
    });
    expect(
      describePictureSelection({
        kind: "descriptor",
        value: "picture:pic_1",
        previewUrl: PIC_1.url,
      }),
    ).toEqual({
      title: "Uploaded photo",
      subtitle: "Your photos",
    });
    expect(describePictureSelection({ kind: "none" })).toEqual({
      title: "No picture",
      subtitle: "Default initials",
    });

    const shuffledSprite = shufflePictureSelection({ kind: "descriptor", value: "sprite:courier" });
    expect(shuffledSprite.kind).toBe("descriptor");
    if (shuffledSprite.kind === "descriptor") {
      expect(shuffledSprite.value).not.toBe("sprite:courier");
      expect(shuffledSprite.value.startsWith("sprite:")).toBe(true);
    }

    const shuffledMonogram = shufflePictureSelection({
      kind: "descriptor",
      value: "monogram:indigo:CC",
    });
    expect(shuffledMonogram.kind).toBe("descriptor");
    if (shuffledMonogram.kind === "descriptor") {
      expect(shuffledMonogram.value).not.toBe("monogram:indigo:CC");
      expect(shuffledMonogram.value.endsWith(":CC")).toBe(true);
    }

    const shuffledNone = shufflePictureSelection({ kind: "none" });
    expect(shuffledNone.kind).toBe("descriptor");
  });
});
