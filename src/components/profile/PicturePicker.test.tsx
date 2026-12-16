import { afterEach, beforeEach, describe, expect, rs, test } from "@rstest/core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as actualPictureLibrary from "@/lib/pictureLibrary" with { rstest: "importActual" };
import type { LibraryPicture } from "@/lib/pictureLibrary";
import {
  describePictureSelection,
  PicturePicker,
  type PictureSelection,
  resolvePictureSelection,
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
        nameHint="Ada Lovelace"
        onSelectionChange={(sel) => selections.push(sel)}
      />,
    );

    expect(screen.getByText("Your photos")).toBeInTheDocument();
    expect(screen.getByText("Presets")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Initials/)).toBeNull();
    const courierBtn = screen.getByRole("button", { name: "Fumi" });
    expect(courierBtn.querySelector("img")).toHaveAttribute(
      "src",
      "/picture/sprite?variant=courier",
    );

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

    // Selecting a valid file stages pending_upload without calling uploadLibraryPicture yet
    const pngFile = new File(["png"], "a.png", { type: "image/png" });
    fireEvent.change(fileInput, {
      target: { files: [pngFile] },
    });
    expect(mocks.uploadLibraryPicture).not.toHaveBeenCalled();
    expect(selections.at(-1)).toMatchObject({
      kind: "pending_upload",
      file: pngFile,
      contentType: "image/png",
    });

    // Replace staged upload with another file (revokes previous object URL) and click it
    const pngFile2 = new File(["png2"], "b.png", { type: "image/png" });
    fireEvent.change(fileInput, {
      target: { files: [pngFile2] },
    });
    await user.click(screen.getByRole("button", { name: "Selected photo" }));

    // Click upload tile in populated grid
    const uploadTile = screen.getByRole("button", { name: /Upload/ });
    await user.click(uploadTile);
    expect(clickSpy).toHaveBeenCalledTimes(2);

    // Deleting staged upload removes it locally without calling deleteLibraryPicture
    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    expect(mocks.deleteLibraryPicture).not.toHaveBeenCalled();
    expect(selections.at(-1)).toEqual({ kind: "none" });

    // Deleting staged upload while preset is active leaves preset selected
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    await user.click(screen.getByRole("button", { name: "Fumi" }));
    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    expect(selections.at(-1)).toEqual({ kind: "descriptor", value: "sprite:courier" });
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
        onSelectionChange={(sel) => selections.push(sel)}
        onUnauthenticated={onUnauthenticated}
      />,
    );

    expect(await screen.findByText("In use")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Selected photo" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Delete PIC_1 stages pendingDeletes without calling deleteLibraryPicture immediately
    await user.click(screen.getByRole("button", { name: "Delete photo" }));
    expect(mocks.deleteLibraryPicture).not.toHaveBeenCalled();
    expect(selections.at(-1)).toEqual({
      kind: "descriptor",
      value: "/picture/tok2/256",
      pendingDeletes: ["pic_1"],
    });

    // Load more fails once, then loads remaining to hit 50-photo limit
    await user.click(screen.getByRole("button", { name: "Load more photos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/session ended/i);

    await user.click(screen.getByRole("button", { name: "Load more photos" }));
    expect(await screen.findByText(/50 \/ 50 photos/)).toBeInTheDocument();

    // Delete the currently selected photo while on photo tab -> emits none with pendingDeletes
    await user.click(screen.getAllByRole("button", { name: "Select photo" })[0] as HTMLElement);
    await user.click(screen.getAllByRole("button", { name: "Delete photo" })[0] as HTMLElement);

    // Select PIC_1 (deletable), switch to Fumi preset, then delete PIC_1 (covers activeKind !== "photo" with selectedPhoto === item)
    await user.click(screen.getAllByRole("button", { name: "Select photo" })[1] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Fumi" }));
    await user.click(screen.getAllByRole("button", { name: "Delete photo" })[0] as HTMLElement);
    expect(selections.at(-1)).toEqual({
      kind: "descriptor",
      value: "sprite:courier",
      pendingDeletes: ["pic_1", "pic_extra_0", "pic_extra_1"],
    });
  });

  test("handles non-unauth errors, null initialPicture, and unmounts cleanly while requests are pending", async () => {
    const user = userEvent.setup();

    mocks.listLibraryPictures
      .mockResolvedValueOnce({ ok: false, code: "unavailable" })
      .mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1], next: "cur_2" } })
      .mockResolvedValueOnce({ ok: false, code: "unavailable" });

    const v1 = render(<PicturePicker initialPicture={null} onSelectionChange={rs.fn()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't available/i);

    await user.click(screen.getByRole("button", { name: "Try again" }));
    await user.click(await screen.findByRole("button", { name: "Load more photos" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/isn't available/i);
    v1.unmount();

    // Unmount while list and loadMore are pending
    let resolveList!: (v: unknown) => void;
    mocks.listLibraryPictures.mockImplementationOnce(() => new Promise((r) => (resolveList = r)));
    const v2 = render(
      <PicturePicker initialPicture="/picture/tok1/256" onSelectionChange={rs.fn()} />,
    );
    v2.unmount();
    resolveList({ ok: true, data: { pictures: [] } });

    let resolveMore!: (v: unknown) => void;
    mocks.listLibraryPictures
      .mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1], next: "cur_2" } })
      .mockImplementationOnce(() => new Promise((r) => (resolveMore = r)));
    const v3 = render(
      <PicturePicker initialPicture="/picture/tok1/256" onSelectionChange={rs.fn()} />,
    );
    await user.click(await screen.findByRole("button", { name: "Load more photos" }));
    v3.unmount();
    resolveMore({ ok: true, data: { pictures: [] } });

    // Initial upload URL not present on the first page leaves no photo selected.
    mocks.listLibraryPictures.mockResolvedValueOnce({ ok: true, data: { pictures: [PIC_1] } });
    render(<PicturePicker initialPicture="/picture/missing/256" onSelectionChange={rs.fn()} />);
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
        value: "https://auth.susu.dev/picture/sprite?variant=courier",
      }),
    ).toEqual({
      title: "Fumi",
      subtitle: "Preset",
    });
    expect(
      describePictureSelection({
        kind: "descriptor",
        value: "https://auth.susu.dev/picture/monogram?text=CC&theme=indigo",
      }),
    ).toEqual({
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
    expect(
      describePictureSelection({
        kind: "pending_upload",
        file: new File(["x"], "a.png", { type: "image/png" }),
        contentType: "image/png",
        previewUrl: "blob:1",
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

    const shuffledNone = shufflePictureSelection({ kind: "none", pendingDeletes: ["pic_1"] });
    expect(shuffledNone).toMatchObject({ kind: "descriptor", pendingDeletes: ["pic_1"] });
  });

  test("resolvePictureSelection commits staged deletes and uploads on save", async () => {
    const file = new File(["png"], "a.png", { type: "image/png" });
    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: true, data: PIC_1 });
    mocks.uploadLibraryPicture.mockResolvedValueOnce({ ok: true, data: PIC_2 });

    expect(
      await resolvePictureSelection({
        kind: "pending_upload",
        file,
        contentType: "image/png",
        previewUrl: "blob:1",
        pendingDeletes: ["pic_1"],
      }),
    ).toEqual({ ok: true, descriptor: PIC_2.descriptor });
    expect(mocks.deleteLibraryPicture).toHaveBeenCalledWith("pic_1");
    expect(mocks.uploadLibraryPicture).toHaveBeenCalledWith(file, "image/png");

    mocks.deleteLibraryPicture.mockResolvedValueOnce({ ok: false, code: "picture_in_use" });
    expect(await resolvePictureSelection({ kind: "none", pendingDeletes: ["pic_2"] })).toEqual({
      ok: false,
      code: "picture_in_use",
    });

    mocks.uploadLibraryPicture.mockResolvedValueOnce({ ok: false, code: "picture_limit_reached" });
    expect(
      await resolvePictureSelection({
        kind: "pending_upload",
        file,
        contentType: "image/png",
        previewUrl: "blob:2",
      }),
    ).toEqual({ ok: false, code: "picture_limit_reached" });

    expect(await resolvePictureSelection({ kind: "descriptor", value: "sprite:coat" })).toEqual({
      ok: true,
      descriptor: "sprite:coat",
    });
    expect(await resolvePictureSelection({ kind: "none" })).toEqual({
      ok: true,
      descriptor: null,
    });
  });
});
