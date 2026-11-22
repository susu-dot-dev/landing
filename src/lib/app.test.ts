import { expect, rs, test } from "@rstest/core";
import { APP_URL, redirectToApp } from "./app";

test("outside a production build the app is the local one on :9894", () => {
  expect(APP_URL).toBe("http://localhost:9894");
});

test("redirectToApp navigates to the app URL", () => {
  const assign = rs.fn();
  rs.stubGlobal("location", { assign });
  try {
    redirectToApp();
    expect(assign).toHaveBeenCalledWith(APP_URL);
  } finally {
    rs.unstubAllGlobals();
  }
});
