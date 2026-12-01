/**
 * Origin of the authsu API, injected at build time (see `source.define` in rsbuild.config.ts).
 * Empty in dev and tests, so calls stay same-origin and go through the dev proxy. In a production
 * build it is https://auth.susu.dev: the UI host (susu.dev) is a static-assets Worker with no
 * handler for /api, so a relative path there answers 405. Override with PUBLIC_API_BASE_URL.
 */
declare const __API_BASE_URL__: string;

const base = __API_BASE_URL__.replace(/\/+$/, "");

/** Resolves an API path such as "/oauth/userinfo" or "/api/key" against the configured API origin. */
export const apiUrl = (path: string): string => `${base}${path}`;
