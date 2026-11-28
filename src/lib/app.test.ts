import { expect, rs, test } from "@rstest/core";
import { APP_LOGIN_URL, APP_URL, redirectToApp } from "./app";

test("outside a production build the app is the local one on :9894", () => {
  expect(APP_URL).toBe("http://localhost:9894");
});

test("the login URL is the app's /api/auth/login", () => {
  expect(APP_LOGIN_URL).toBe("http://localhost:9894/api/auth/login");
});

test("redirectToApp navigates to the app's login URL", () => {
  const assign = rs.fn();
  rs.stubGlobal("location", { assign });
  try {
    redirectToApp();
    expect(assign).toHaveBeenCalledWith(APP_LOGIN_URL);
  } finally {
    rs.unstubAllGlobals();
  }
});
