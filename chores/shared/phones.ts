// A linked phone is stored as the name of the Home Assistant action that
// pushes to it, `mobile_app_pixel_8`. That name is all the app knows about
// the phone, so the readable name is made from it, on the server for the list
// of phones and on the page for a link Home Assistant no longer knows.

/**
 * The only action names that may be stored or called. Anything else must never
 * reach Home Assistant: `notify.notify` pushes to every device.
 */
export const PHONE_SERVICE = /^mobile_app_[a-z0-9_]+$/;

const PREFIX = "mobile_app_";

/** Product names that a capital first letter gets wrong. */
const SPELLINGS: Record<string, string> = {
  iphone: "iPhone",
  ipad: "iPad",
  oneplus: "OnePlus",
  se: "SE",
  xr: "XR",
  xs: "XS",
};

/** `mobile_app_pixel_8` → "Pixel 8", `mobile_app_annas_iphone` → "Annas iPhone". */
export function phoneLabel(service: string): string {
  const name = service.startsWith(PREFIX) ? service.slice(PREFIX.length) : service;
  return name
    .split("_")
    .filter((word) => word !== "")
    .map((word) => SPELLINGS[word] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
