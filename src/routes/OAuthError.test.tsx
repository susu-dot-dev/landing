import { expect, test } from "@rstest/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "react-router";
import { createTestRouter } from "@/router";

const renderAt = (path: string) => render(<RouterProvider router={createTestRouter([path])} />);

test("a known code gets its fixed text", () => {
  renderAt("/oauth/error?error=temporarily_unavailable");
  expect(
    screen.getByRole("heading", { name: "Sign-in couldn't be completed" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("details couldn't be fetched");
});

test("an unknown or missing code gets the generic text and is never echoed", () => {
  const { unmount } = renderAt("/oauth/error?error=%3Cb%3Eevil%3C%2Fb%3E");
  expect(screen.getByRole("alert")).toHaveTextContent("couldn't be completed");
  expect(screen.queryByText(/evil/)).not.toBeInTheDocument();
  unmount();

  renderAt("/oauth/error");
  expect(screen.getByRole("alert")).toHaveTextContent("couldn't be completed");
});

test("inherited object keys are not treated as codes", () => {
  renderAt("/oauth/error?error=constructor");
  expect(screen.getByRole("alert")).toHaveTextContent("Go back to the app and try again");
});

test("it links home", async () => {
  renderAt("/oauth/error?error=invalid_client");
  await userEvent.click(screen.getByRole("link", { name: "Back to susu.dev" }));
  expect(screen.getByRole("heading", { level: 1, name: "susu.dev" })).toBeInTheDocument();
});
