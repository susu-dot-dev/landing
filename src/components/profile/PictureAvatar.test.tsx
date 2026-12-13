import { expect, test } from "@rstest/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { PictureAvatar } from "./PictureAvatar";

test("renders nothing when picture and fallbackSprite are absent", () => {
  const { container } = render(<PictureAvatar palette="sumi" />);
  expect(container.firstChild).toBeNull();
});

test("renders sprite when picture is sprite: or falls back to fallbackSprite", () => {
  const { rerender, container } = render(
    <PictureAvatar picture="sprite:sari" palette="twilight" size="sm" bobDelaySec={-0.5} />,
  );
  const img = container.querySelector("img") as HTMLImageElement;
  expect(img).toHaveAttribute("data-picture-kind", "sprite");
  expect(img).toHaveAttribute("data-variant", "sari");
  expect(img.getAttribute("src")).toContain("/soots/twilight/sari-160.webp");
  expect(img.style.animationDelay).toBe("-0.5s");

  rerender(
    <PictureAvatar
      picture=""
      fallbackSprite="courier"
      palette="nocturne"
      decorative={false}
      alt="Courier soot"
    />,
  );
  const nonDec = screen.getByRole("img", { name: "Courier soot" });
  expect(nonDec).toHaveAttribute("data-variant", "courier");
});

test("renders monogram medallion with theme gradient and text", () => {
  render(
    <PictureAvatar
      picture="monogram:indigo:AK"
      palette="sumi"
      size="lg"
      decorative={false}
      alt="Ada Lovelace"
    />,
  );
  const avatar = screen.getByRole("img", { name: "Ada Lovelace" });
  expect(avatar).toHaveAttribute("data-picture-kind", "monogram");
  expect(avatar).toHaveAttribute("data-theme", "indigo");
  expect(avatar).toHaveAttribute("data-size", "lg");
  expect(avatar).toHaveTextContent("AK");
});

test("renders upload image with srcSet and falls back on error, resetting when URL changes", () => {
  const { rerender, container } = render(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/0123/256"
      fallbackSprite="blazer"
      palette="sumi"
      size="xs"
    />,
  );
  const uploadImg = container.querySelector("img.picture-avatar-upload-img") as HTMLImageElement;
  expect(uploadImg).toHaveAttribute("src", "https://auth.susu.dev/picture/0123/256");
  expect(uploadImg.getAttribute("srcset")).toContain("/picture/0123/64 64w");

  fireEvent.error(uploadImg);
  const fallbackImg = container.querySelector("img") as HTMLImageElement;
  expect(fallbackImg).toHaveAttribute("data-picture-kind", "sprite");
  expect(fallbackImg).toHaveAttribute("data-variant", "blazer");

  // Changing URL resets failed state and renders the new upload.
  rerender(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/9999/custom"
      fallbackSprite="blazer"
      palette="sumi"
      decorative={false}
      alt="Custom upload"
    />,
  );
  const nextImg = screen.getByRole("img", { name: "Custom upload" });
  expect(nextImg).toHaveAttribute("src", "https://auth.susu.dev/picture/9999/custom");
  expect(nextImg.getAttribute("srcset")).toBeNull();

  // Error with no fallbackSprite renders null.
  rerender(<PictureAvatar picture="https://auth.susu.dev/picture/dead/256" palette="sumi" />);
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.firstChild).toBeNull();
});

test("renders trusted local previewSrc directly as upload medallion", () => {
  const { container } = render(
    <PictureAvatar picture="sprite:courier" previewSrc="blob:local-preview" palette="sumi" />,
  );
  const img = container.querySelector("img.picture-avatar-upload-img") as HTMLImageElement;
  expect(img).toHaveAttribute("src", "blob:local-preview");
  expect(img.getAttribute("srcset")).toBeNull();
});

test("renders neutral initials fallback when picture is unset and fallbackName is provided", () => {
  const { container, rerender } = render(
    <PictureAvatar picture={null} fallbackName="Claude Code" palette="sumi" />,
  );
  const decorative = container.querySelector('[data-picture-kind="initials"]') as HTMLElement;
  expect(decorative).toHaveTextContent("CC");
  expect(decorative).toHaveAttribute("aria-hidden", "true");

  rerender(
    <PictureAvatar
      picture={null}
      fallbackName="Ada Lovelace"
      palette="twilight"
      decorative={false}
      alt="Ada Lovelace"
    />,
  );
  expect(screen.getByRole("img", { name: "Ada Lovelace" })).toHaveTextContent("AL");
});
