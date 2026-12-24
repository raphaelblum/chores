// The page's side of the API (SPEC "API"): one function per endpoint, typed by
// `shared/api.ts`.
//
// All paths are relative, without a leading slash: behind the Home Assistant
// ingress the app lives under a prefix that is only known at runtime.
import type {
  ApiError,
  CompleteInput,
  CompleteResult,
  Completion,
  HistoryPage,
  MemberInput,
  Phone,
  PostponeInput,
  RoomInput,
  Settings,
  SetupInput,
  State,
  TaskInput,
  TaskUpdate,
} from "../../shared/api.ts";

/** What is wrong, per field, in German (the `fields` of a 422 answer). */
export type FieldErrors = NonNullable<ApiError["fields"]>;

export const NO_CONNECTION = "Keine Verbindung zum Server.";

/**
 * A request that did not go through. `message` is German and can be shown as
 * it is.
 */
export class ApiFailure extends Error {
  /** The HTTP status, 0 when the server could not be reached at all. */
  status: number;
  /** The fields a 422 names; empty otherwise. */
  fields: FieldErrors;
  /** The current state a 409 carries, so the page can show what really is. */
  state: State | null;

  constructor(status: number, message: string, fields: FieldErrors = {}, state: State | null = null) {
    super(message);
    this.name = "ApiFailure";
    this.status = status;
    this.fields = fields;
    this.state = state;
  }
}

/** Past this a request counts as lost: nobody waits longer with a phone in one hand. */
const TIMEOUT_MS = 12_000;
/** The server itself has to ask Home Assistant first. */
const SLOW_MS = 30_000;

async function request<T>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
  timeout = TIMEOUT_MS,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      signal: AbortSignal.timeout(timeout),
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    // The browser's own words are English and say nothing more than this.
    throw new ApiFailure(0, NO_CONNECTION);
  }

  if (!res.ok) {
    const answer = (await res.json().catch(() => ({}))) as Partial<ApiError>;
    // The server always says what is wrong, also when it fails itself. A 5xx
    // without its words comes from a proxy on the way (the ingress, while the
    // add-on restarts) that could not reach it.
    const message =
      typeof answer.error === "string" && answer.error !== ""
        ? answer.error
        : res.status >= 500
          ? NO_CONNECTION
          : `Der Server meldet einen Fehler (${res.status}).`;
    throw new ApiFailure(res.status, message, answer.fields ?? {}, answer.state ?? null);
  }

  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiFailure(res.status, "Die Antwort des Servers war nicht lesbar.");
  }
}

export const api = {
  health: () => request<{ ok: true }>("GET", "api/health"),
  state: () => request<State>("GET", "api/state"),

  // ---- Household ----

  /** 409 once the household is set up; the failure then carries the state. */
  setup: (input: SetupInput) => request<State>("POST", "api/setup", input),
  updateMember: (id: number, input: MemberInput) =>
    request<State>("PATCH", `api/members/${id}`, input),
  /** The phones Home Assistant can push to. 503 without Home Assistant. */
  phones: () => request<Phone[]>("GET", "api/phones", undefined, SLOW_MS),
  /** 422 without a linked phone, 409 (with the state) when the link is broken. */
  testNotification: (memberId: number) =>
    request<{ ok: true }>("POST", `api/members/${memberId}/test-notification`, undefined, SLOW_MS),
  saveSettings: (settings: Settings) => request<State>("PUT", "api/settings", settings),

  // ---- Rooms ----

  createRoom: (input: RoomInput) => request<State>("POST", "api/rooms", input),
  renameRoom: (id: number, input: RoomInput) => request<State>("PATCH", `api/rooms/${id}`, input),
  /** Its tasks lose their room. */
  deleteRoom: (id: number) => request<State>("DELETE", `api/rooms/${id}`),

  // ---- Tasks ----

  createTask: (input: TaskInput) => request<State>("POST", "api/tasks", input),
  updateTask: (id: number, input: TaskUpdate) => request<State>("PATCH", `api/tasks/${id}`, input),
  deleteTask: (id: number) => request<State>("DELETE", `api/tasks/${id}`),
  restoreTask: (id: number) => request<State>("POST", `api/tasks/${id}/restore`),
  /** 409 (with the state) when the other phone was faster. */
  completeTask: (id: number, input: CompleteInput) =>
    request<CompleteResult>("POST", `api/tasks/${id}/complete`, input),
  /** Recurring tasks only. */
  skipTask: (id: number, input: CompleteInput) =>
    request<CompleteResult>("POST", `api/tasks/${id}/skip`, input),
  postponeTask: (id: number, input: PostponeInput) =>
    request<State>("POST", `api/tasks/${id}/postpone`, input),

  // ---- History ----

  /** One task's entries, newest first. */
  taskHistory: (taskId: number) => request<Completion[]>("GET", `api/tasks/${taskId}/history`),
  /** A page of the household's history, newest first; `before` is the `next` of the page above. */
  history: (page: { before?: number | null; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (page.before != null) query.set("before", String(page.before));
    if (page.limit != null) query.set("limit", String(page.limit));
    const text = query.toString();
    return request<HistoryPage>("GET", text ? `api/history?${text}` : "api/history");
  },
  /** Takes a history entry back. 409 unless it is the task's latest entry. */
  undoCompletion: (completionId: number) =>
    request<State>("DELETE", `api/completions/${completionId}`),
};

/** An error as a page can put it in front of the user. */
export function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
