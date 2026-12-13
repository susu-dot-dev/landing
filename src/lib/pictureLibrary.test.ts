import { describe, expect, rs, test } from "@rstest/core";
import {
  deleteLibraryPicture,
  listLibraryPictures,
  PICTURE_LIBRARY_ERROR_MESSAGES,
  uploadLibraryPicture,
} from "./pictureLibrary";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_PIC = {
  id: "pic_1",
  url: "https://auth.susu.dev/picture/tok1/256",
  descriptor: "picture:pic_1",
  inUse: 0,
  createdAt: 1700000000,
};

describe("pictureLibrary API client", () => {
  test("listLibraryPictures parses page, cursor, and query parameters", async () => {
    const fetchFn = rs
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ pictures: [SAMPLE_PIC], next: "cur_2" }))
      .mockResolvedValueOnce(jsonResponse({ pictures: [] }));

    const first = await listLibraryPictures({ cursor: "cur_1", limit: 20 }, fetchFn);
    expect(first).toEqual({ ok: true, data: { pictures: [SAMPLE_PIC], next: "cur_2" } });
    expect(fetchFn.mock.calls[0]?.[0]).toBe("/api/pictures?cursor=cur_1&limit=20");

    const second = await listLibraryPictures({}, fetchFn);
    expect(second).toEqual({ ok: true, data: { pictures: [] } });
    expect(fetchFn.mock.calls[1]?.[0]).toBe("/api/pictures");
  });

  test("uploadLibraryPicture posts raw image bytes and parses created picture", async () => {
    const fetchFn = rs.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(SAMPLE_PIC, 201));
    const blob = new Blob(["png"], { type: "image/png" });

    const res = await uploadLibraryPicture(blob, "image/png", fetchFn);
    expect(res).toEqual({ ok: true, data: SAMPLE_PIC });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("/api/pictures");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "Content-Type": "image/png", Accept: "application/json" });
    expect(init?.body).toBe(blob);
  });

  test("deleteLibraryPicture sends DELETE with JSON CSRF header", async () => {
    const fetchFn = rs.fn<typeof fetch>().mockResolvedValueOnce(jsonResponse(SAMPLE_PIC));

    const res = await deleteLibraryPicture("pic/1", fetchFn);
    expect(res).toEqual({ ok: true, data: SAMPLE_PIC });
    const [url, init] = fetchFn.mock.calls[0] ?? [];
    expect(url).toBe("/api/pictures/pic%2F1");
    expect(init?.method).toBe("DELETE");
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      Accept: "application/json",
    });
  });

  test("classifies network, HTTP, server error codes, and malformed payloads", async () => {
    const fetchFn = rs
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockResolvedValueOnce(new Response("bad", { status: 401 }))
      .mockResolvedValueOnce(jsonResponse({ error: { code: "body_too_large" } }, 413))
      .mockResolvedValueOnce(new Response("", { status: 415 }))
      .mockResolvedValueOnce(jsonResponse({ code: "picture_in_use" }, 409))
      .mockResolvedValueOnce(jsonResponse({ error: { code: "picture_limit_reached" } }, 409))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(jsonResponse({ error: { code: "mystery" } }, 400))
      .mockResolvedValueOnce(jsonResponse({ detail: "no code" }, 400))
      .mockResolvedValueOnce(jsonResponse({ pictures: "nope" }, 200))
      .mockResolvedValueOnce(jsonResponse({ pictures: [{ id: "" }] }, 200))
      .mockResolvedValueOnce(jsonResponse("not-an-object", 200));

    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "network" });
    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "unauthenticated" });
    expect(await uploadLibraryPicture(new Blob([]), "image/png", fetchFn)).toEqual({
      ok: false,
      code: "body_too_large",
    });
    expect(await uploadLibraryPicture(new Blob([]), "image/png", fetchFn)).toEqual({
      ok: false,
      code: "unsupported_picture_format",
    });
    expect(await deleteLibraryPicture("pic_1", fetchFn)).toEqual({
      ok: false,
      code: "picture_in_use",
    });
    expect(await uploadLibraryPicture(new Blob([]), "image/png", fetchFn)).toEqual({
      ok: false,
      code: "picture_limit_reached",
    });
    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "unavailable" });
    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "unknown" });
    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "unknown" });
    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "unknown" });
    expect(await listLibraryPictures({}, fetchFn)).toEqual({ ok: false, code: "unknown" });
    expect(await deleteLibraryPicture("pic_1", fetchFn)).toEqual({ ok: false, code: "unknown" });
    expect(PICTURE_LIBRARY_ERROR_MESSAGES.picture_in_use).toContain("in use");
  });

  test("uses global fetch when fetchFn is omitted", async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = rs
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ pictures: [] }))
      .mockResolvedValueOnce(jsonResponse(SAMPLE_PIC, 201))
      .mockResolvedValueOnce(jsonResponse(SAMPLE_PIC));
    try {
      expect((await listLibraryPictures()).ok).toBe(true);
      expect((await uploadLibraryPicture(new Blob(["x"]), "image/png")).ok).toBe(true);
      expect((await deleteLibraryPicture("pic_1")).ok).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
