// The way out to Home Assistant's own API: which phones it can push to, and
// the push itself. Inside Home Assistant the Supervisor proxies the Core API
// and hands the add-on its token (`homeassistant_api: true` in config.yaml).
// Outside, for development, the address and token of a real instance or of
// dev/mock-ha.ts stand in for both.
import type { Phone } from "../shared/api.ts";
import { PHONE_SERVICE, phoneLabel } from "../shared/phones.ts";
import { httpMessage } from "./http.ts";

export interface Notification {
  title: string;
  message: string;
  /** Options of the companion app (`tag`, `url`, …), passed on as they are. */
  data?: Record<string, unknown>;
}

/** What the app asks of Home Assistant; the tests put a fake in its place. */
export interface HomeAssistant {
  /** Whether a token is configured, i.e. whether Home Assistant can be reached at all. */
  readonly available: boolean;
  /** The phones that can be pushed to, by label. */
  phones(): Promise<Phone[]>;
  /**
   * One push to one phone. Throws UnknownPhoneError when the phone is gone, and
   * an HttpError for failures that may pass.
   */
  notify(service: string, notification: Notification): Promise<void>;
  /** The household's time zone; null when it can't be read. */
  timeZone(): Promise<string | null>;
  /** Where the app's sidebar panel lives; null outside the Supervisor or on failure. */
  panelPath(): Promise<string | null>;
}

/** Home Assistant has no such phone (any more): the link has to be made again. */
export class UnknownPhoneError extends Error {
  constructor() {
    super("Home Assistant kennt dieses Handy nicht mehr.");
    this.name = "UnknownPhoneError";
  }
}

export interface HomeAssistantOptions {
  /** The Core API, `http://supervisor/core/api`. */
  apiUrl: string;
  token: string | undefined;
  /** Null outside Home Assistant, where there is no Supervisor to ask. */
  supervisorUrl: string | null;
}

const TIMEOUT_MS = 15_000;

export function createHomeAssistant(options: HomeAssistantOptions): HomeAssistant {
  const { token, supervisorUrl } = options;
  const apiUrl = options.apiUrl.replace(/\/+$/, "");
  let slug: string | null = null;

  /** One request with the token; the status is left to the caller. */
  async function request(url: string, body?: unknown): Promise<{ status: number; text: string }> {
    if (!token) throw httpMessage(503, "Das geht nur, wenn die App in Home Assistant läuft.");
    try {
      const res = await fetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { status: res.status, text: await res.text() };
    } catch {
      // The cause is dropped on purpose: for a malformed token, fetch quotes
      // the whole header in its message.
      throw httpMessage(504, "Home Assistant antwortet nicht.");
    }
  }

  function refused(status: number, text: string): Error {
    // HA puts the reason into `message`; a proxy in between may answer in HTML.
    let reason = text;
    try {
      const message = (JSON.parse(text) as { message?: unknown } | null)?.message;
      if (typeof message === "string") reason = message;
    } catch {
      // Not JSON: the text is the reason.
    }
    // Before shortening, so that no part of the token is left at the cut.
    if (token) reason = reason.replaceAll(token, "…");
    return httpMessage(502, `Home Assistant lehnt ab: ${reason.slice(0, 200) || `HTTP ${status}`}`);
  }

  async function read(url: string): Promise<unknown> {
    const { status, text } = await request(url);
    if (status < 200 || status > 299) throw refused(status, text);
    try {
      return JSON.parse(text);
    } catch {
      throw httpMessage(502, "Die Antwort von Home Assistant ist nicht lesbar.");
    }
  }

  /** Whether Home Assistant is done starting; false when it can't be asked. */
  async function isRunning(): Promise<boolean> {
    try {
      return ((await read(`${apiUrl}/config`)) as { state?: unknown }).state === "RUNNING";
    } catch {
      return false;
    }
  }

  return {
    available: Boolean(token),

    async phones() {
      const domains = await read(`${apiUrl}/services`);
      if (!Array.isArray(domains)) {
        throw httpMessage(502, "Die Antwort von Home Assistant ist nicht lesbar.");
      }
      const notify = (domains as { domain?: string; services?: object }[]).find(
        (entry) => entry?.domain === "notify",
      );
      return Object.keys(notify?.services ?? {})
        .filter((service) => PHONE_SERVICE.test(service))
        .map((service) => ({ service, label: phoneLabel(service) }))
        .sort((a, b) => a.label.localeCompare(b.label, "de"));
    },

    async notify(service, notification) {
      if (!PHONE_SERVICE.test(service)) throw new UnknownPhoneError();
      const { status, text } = await request(`${apiUrl}/services/notify/${service}`, notification);
      if (status === 400) {
        // While Home Assistant starts, it answers the same for every phone it
        // hasn't loaded yet.
        if (await isRunning()) throw new UnknownPhoneError();
        throw httpMessage(
          503,
          "Home Assistant ist noch nicht bereit. Bitte später noch einmal versuchen.",
        );
      }
      if (status < 200 || status > 299) throw refused(status, text);
    },

    async timeZone() {
      try {
        const zone = ((await read(`${apiUrl}/config`)) as { time_zone?: unknown }).time_zone;
        if (typeof zone !== "string" || zone === "") return null;
        // A zone this Node doesn't know would make every later look at the
        // clock throw.
        new Intl.DateTimeFormat("en", { timeZone: zone });
        return zone;
      } catch {
        return null;
      }
    },

    async panelPath() {
      if (supervisorUrl === null) return null;
      if (slug === null) {
        try {
          const info = (await read(`${supervisorUrl}/addons/self/info`)) as {
            data?: { slug?: unknown };
          };
          const found = info.data?.slug;
          if (typeof found === "string" && found !== "") slug = found;
        } catch {
          // A push without a tap target is better than none; the next one asks again.
        }
      }
      return slug === null ? null : `/${slug}`;
    },
  };
}

function fromEnvironment(): HomeAssistantOptions {
  const { SUPERVISOR_TOKEN, HA_API_URL, HA_TOKEN } = process.env;
  // Address and token go together, so that the Supervisor's token, which is an
  // administrator's, is never sent to any other address.
  if (SUPERVISOR_TOKEN) {
    return {
      apiUrl: "http://supervisor/core/api",
      token: SUPERVISOR_TOKEN,
      supervisorUrl: "http://supervisor",
    };
  }
  return {
    apiUrl: HA_API_URL ?? "",
    token: HA_API_URL ? HA_TOKEN : undefined,
    supervisorUrl: null,
  };
}

export const homeAssistant: HomeAssistant = createHomeAssistant(fromEnvironment());
