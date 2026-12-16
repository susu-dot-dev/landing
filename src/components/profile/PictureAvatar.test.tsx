import { expect, test } from "@rstest/core";
import { fireEvent, render, screen } from "@testing-library/react";
import { PictureAvatar } from "./PictureAvatar";

test("renders nothing when picture and fallbackSprite are absent", () => {
  const { container } = render(<PictureAvatar />);
  expect(container.firstChild).toBeNull();
});

test("renders sprite image URL from URL or descriptor and falls back on error or unset", () => {
  const { rerender, container } = render(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/sprite?variant=sari"
      size="sm"
      bobDelaySec={-0.5}
    />,
  );
  const img = container.querySelector("img") as HTMLImageElement;
  expect(img).toHaveAttribute("data-picture-kind", "sprite");
  expect(img).toHaveAttribute("data-variant", "sari");
  expect(img.getAttribute("src")).toBe("https://auth.susu.dev/picture/sprite?variant=sari");
  expect(img.style.animationDelay).toBe("-0.5s");

  rerender(<PictureAvatar picture="sprite:sari" size="sm" />);
  expect((container.querySelector("img") as HTMLImageElement).getAttribute("src")).toBe(
    "/picture/sprite?variant=sari",
  );

  rerender(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/sprite?variant=sari"
      fallbackName="Courier Soot"
      decorative={false}
      alt="Sari soot"
    />,
  );
  fireEvent.error(screen.getByRole("img", { name: "Sari soot" }));
  expect(container.querySelector('[data-picture-kind="initials"]')).toHaveTextContent("CS");

  rerender(
    <PictureAvatar picture="" fallbackSprite="courier" decorative={false} alt="Courier soot" />,
  );
  const nonDec = screen.getByRole("img", { name: "Courier soot" });
  expect(nonDec).toHaveAttribute("data-variant", "courier");
  expect(nonDec).toHaveAttribute("src", "/picture/sprite?variant=courier");
});

test("renders monogram via backend image URL and falls back on error", () => {
  const { rerender, container } = render(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/monogram?text=AK&theme=indigo"
      size="lg"
      decorative={false}
      alt="Ada Lovelace"
    />,
  );
  const img = screen.getByRole("img", { name: "Ada Lovelace" });
  expect(img).toHaveAttribute("src", "https://auth.susu.dev/picture/monogram?text=AK&theme=indigo");
  const avatar = container.querySelector('[data-picture-kind="monogram"]') as HTMLElement;
  expect(avatar).toHaveAttribute("data-theme", "indigo");
  expect(avatar).toHaveAttribute("data-size", "lg");
  expect(avatar).not.toHaveTextContent("AK");

  rerender(<PictureAvatar picture="monogram:indigo:AK" size="md" />);
  const descriptorImg = container.querySelector("img") as HTMLImageElement;
  expect(descriptorImg).toHaveAttribute("src", "/picture/monogram?text=AK&theme=indigo");

  fireEvent.error(descriptorImg);
  expect(container.firstChild).toBeNull();
});

test("renders upload image with srcSet and falls back on error, resetting when URL changes", () => {
  const { rerender, container } = render(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/0123/256"
      fallbackSprite="blazer"
      size="xs"
    />,
  );
  const uploadImg = container.querySelector("img.picture-avatar-img") as HTMLImageElement;
  expect(uploadImg).toHaveAttribute("src", "https://auth.susu.dev/picture/0123/256");
  expect(uploadImg.getAttribute("srcset")).toContain("/picture/0123/64 64w");

  fireEvent.error(uploadImg);
  const fallbackImg = container.querySelector("img") as HTMLImageElement;
  expect(fallbackImg).toHaveAttribute("data-picture-kind", "sprite");
  expect(fallbackImg).toHaveAttribute("data-variant", "blazer");

  // Firing error on the fallback sprite does not flip back to the broken primary URL.
  fireEvent.error(fallbackImg);
  expect(container.querySelector("img")).toHaveAttribute("data-picture-kind", "sprite");

  // Changing URL resets failed state and renders the new upload.
  rerender(
    <PictureAvatar
      picture="https://auth.susu.dev/picture/9999/custom"
      fallbackSprite="blazer"
      decorative={false}
      alt="Custom upload"
    />,
  );
  const nextImg = screen.getByRole("img", { name: "Custom upload" });
  expect(nextImg).toHaveAttribute("src", "https://auth.susu.dev/picture/9999/custom");
  expect(nextImg.getAttribute("srcset")).toBeNull();

  // Error with no fallbackSprite renders null.
  rerender(<PictureAvatar picture="https://auth.susu.dev/picture/dead/256" />);
  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.firstChild).toBeNull();
});

test("renders trusted local previewSrc directly as upload medallion", () => {
  const { container } = render(
    <PictureAvatar picture="sprite:courier" previewSrc="blob:local-preview" />,
  );
  const img = container.querySelector("img.picture-avatar-img") as HTMLImageElement;
  expect(img).toHaveAttribute("src", "blob:local-preview");
  expect(img.getAttribute("srcset")).toBeNull();
});

test("renders neutral initials fallback when picture is unset and fallbackName is provided", () => {
  const { container, rerender } = render(
    <PictureAvatar picture={null} fallbackName="Claude Code" />,
  );
  const decorative = container.querySelector('[data-picture-kind="initials"]') as HTMLElement;
  expect(decorative).toHaveTextContent("CC");
  expect(decorative).toHaveAttribute("aria-hidden", "true");

  rerender(
    <PictureAvatar
      picture={null}
      fallbackName="Ada Lovelace"
      decorative={false}
      alt="Ada Lovelace"
    />,
  );
  expect(screen.getByRole("img", { name: "Ada Lovelace" })).toHaveTextContent("AL");
});
