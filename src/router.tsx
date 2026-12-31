import { createBrowserRouter, createMemoryRouter, type RouteObject } from "react-router";
import { Approve } from "@/routes/Approve";
import { FirstRun } from "@/routes/FirstRun";
import { Home } from "@/routes/Home";
import { Layout } from "@/routes/Layout";
import { NotFound } from "@/routes/NotFound";
import { OAuthConsent } from "@/routes/OAuthConsent";
import { OAuthError } from "@/routes/OAuthError";
import { OAuthLogin } from "@/routes/OAuthLogin";
import { Profile } from "@/routes/Profile";

export const routes: RouteObject[] = [
  {
    path: "/",
    Component: Layout,
    children: [
      { index: true, Component: Home },
      {
        Component: Profile,
        children: [
          { path: "profile", element: null },
          { path: "agents", element: null },
        ],
      },
      { path: "approve", Component: Approve },
      { path: "approve/:approvalId", Component: Approve },
      { path: "admin/first-run", Component: FirstRun },
      { path: "oauth/login", Component: OAuthLogin },
      { path: "oauth/consent", Component: OAuthConsent },
      { path: "oauth/error", Component: OAuthError },
      { path: "*", Component: NotFound },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);

/** For tests: the same route table with no browser history. */
export const createTestRouter = (initialEntries: string[] = ["/"]) =>
  createMemoryRouter(routes, { initialEntries });
