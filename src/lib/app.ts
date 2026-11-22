/**
 * Origin of the app a signed-in user belongs in, injected at build time (see `source.define` in
 * rsbuild.config.ts). https://app.susu.dev in a production build, http://localhost:9894 in dev
 * and tests. Override with PUBLIC_APP_URL.
 */
declare const __APP_URL__: string;

export const APP_URL = __APP_URL__;

/** Sends the browser to the app. A full navigation: the app is a different origin. */
export function redirectToApp(): void {
  window.location.assign(APP_URL);
}
