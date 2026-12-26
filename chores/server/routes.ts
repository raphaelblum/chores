// Every endpoint of the API in one table (SPEC "API"). A new endpoint is one
// more entry.
import type { IncomingMessage } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import type {
  CompleteInput,
  CompleteResult,
  Completion,
  MemberInput,
  PostponeInput,
  RoomInput,
  Settings,
  SetupInput,
  State,
  TaskInput,
  TaskUpdate,
} from "../shared/api.ts";
import type { Clock } from "./clock.ts";
import { historyPage, taskHistory } from "./history.ts";
import { UnknownPhoneError, type HomeAssistant } from "./homeassistant.ts";
import { HttpError, httpMessage, readJson } from "./http.ts";
import { setUpMembers, updateMember } from "./members.ts";
import { sendTestNotification } from "./reminders.ts";
import { createRoom, deleteRoom, renameRoom } from "./rooms.ts";
import { createRouter, type Router } from "./router.ts";
import { readState, updateSettings } from "./state.ts";
import {
  completeTask,
  createTask,
  deleteTask,
  postponeTask,
  restoreTask,
  skipTask,
  undoCompletion,
  updateTask,
} from "./tasks.ts";

export function apiRouter(db: DatabaseSync, ha: HomeAssistant, clock: Clock): Router {
  const state = (): State => readState(db, ha, clock);
  const result = (completion: Completion): CompleteResult => ({ state: state(), completion });

  const find = createRouter({
    "GET /api/health": () => ({ ok: true }),
    "GET /api/state": () => state(),

    // ---- Household ----

    "POST /api/setup": async (req) => {
      setUpMembers(db, await readBody<SetupInput>(req));
      return state();
    },

    "PATCH /api/members/:id": async (req, { id }) => {
      updateMember(db, id, await readBody<MemberInput>(req));
      return state();
    },

    "GET /api/phones": () => ha.phones(),

    "POST /api/members/:id/test-notification": async (_req, { id }) => {
      try {
        await sendTestNotification(db, ha, clock, id);
      } catch (err) {
        if (!(err instanceof UnknownPhoneError)) throw err;
        throw httpMessage(
          409,
          "Home Assistant kennt dieses Handy nicht mehr. Bitte neu verknüpfen.",
        );
      }
      return { ok: true };
    },

    "PUT /api/settings": async (req) => {
      updateSettings(db, await readBody<Settings>(req));
      return state();
    },

    "POST /api/rooms": async (req) => {
      createRoom(db, await readBody<RoomInput>(req));
      return state();
    },

    "PATCH /api/rooms/:id": async (req, { id }) => {
      renameRoom(db, id, await readBody<RoomInput>(req));
      return state();
    },

    "DELETE /api/rooms/:id": (_req, { id }) => {
      deleteRoom(db, id);
      return state();
    },

    // ---- Tasks ----

    "POST /api/tasks": async (req) => {
      createTask(db, clock, await readBody<TaskInput>(req));
      return state();
    },

    "PATCH /api/tasks/:id": async (req, { id }) => {
      updateTask(db, clock, id, await readBody<TaskUpdate>(req));
      return state();
    },

    "DELETE /api/tasks/:id": (_req, { id }) => {
      deleteTask(db, clock, id);
      return state();
    },

    "POST /api/tasks/:id/restore": (_req, { id }) => {
      restoreTask(db, clock, id);
      return state();
    },

    "POST /api/tasks/:id/complete": async (req, { id }) =>
      result(completeTask(db, clock, id, await readBody<CompleteInput>(req))),

    "POST /api/tasks/:id/skip": async (req, { id }) =>
      result(skipTask(db, clock, id, await readBody<CompleteInput>(req))),

    "POST /api/tasks/:id/postpone": async (req, { id }) => {
      postponeTask(db, clock, id, await readBody<PostponeInput>(req));
      return state();
    },

    // ---- History ----

    "GET /api/tasks/:id/history": (_req, { id }) => taskHistory(db, id),

    "GET /api/history": (req) => {
      const query = new URLSearchParams(req.url?.split("?")[1]);
      return historyPage(db, {
        before: readNumber(query, "before"),
        limit: readNumber(query, "limit"),
      });
    },

    "DELETE /api/completions/:id": (_req, { id }) => {
      undoCompletion(db, clock, id);
      return state();
    },
  });

  // A 409 means that the page was showing something out of date. The state is
  // added here, once, so that no such answer can go out without it.
  return (method, pathname) => {
    const handle = find(method, pathname);
    if (!handle) return undefined;
    return async (req) => {
      try {
        return await handle(req);
      } catch (err) {
        if (!(err instanceof HttpError) || err.status !== 409) throw err;
        throw new HttpError(409, { ...err.payload, state: state() });
      }
    };
  };
}

/** The body as an object; its fields are still to be checked by whoever reads them. */
async function readBody<T>(req: IncomingMessage): Promise<T> {
  const body = await readJson<unknown>(req);
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw httpMessage(400, "Die Anfrage ist unvollständig.");
  }
  return body as T;
}

/** A whole number from the query, or undefined when it isn't given. */
function readNumber(query: URLSearchParams, name: string): number | undefined {
  const text = query.get(name);
  if (text === null) return undefined;
  if (!/^\d{1,15}$/.test(text)) throw httpMessage(400, `„${name}“ muss eine Zahl sein.`);
  return Number(text);
}
