const assert = require("node:assert/strict");
const test = require("node:test");
const { CodexAppServer } = require("../electron/codex.cjs");

test("starting a Codex message creates a thread and starts a turn in its chat", async () => {
  const server = new CodexAppServer();
  const requests = [];
  server.connect = async () => {};
  server.request = async (method, params) => {
    requests.push({ method, params });
    if (method === "thread/start") return { thread: { id: "thread-1" } };
    return {};
  };

  const threadId = await server.sendMessage({
    cwd: "C:/work/project",
    text: "Inspect this project",
    chatId: "chat-1",
  });

  assert.equal(threadId, "thread-1");
  assert.equal(server.threadChats.get("thread-1"), "chat-1");
  assert.deepEqual(requests.map(({ method }) => method), ["thread/start", "turn/start"]);
  assert.deepEqual(requests[1].params.input, [
    { type: "text", text: "Inspect this project" },
  ]);
  assert.deepEqual(requests[1].params.sandboxPolicy, {
    type: "workspaceWrite",
    writableRoots: ["C:/work/project"],
    networkAccess: false,
  });
});

test("sending to an existing thread resumes it before starting the turn", async () => {
  const server = new CodexAppServer();
  const methods = [];
  server.connect = async () => {};
  server.request = async (method) => {
    methods.push(method);
    return {};
  };

  const result = await server.sendMessage({
    cwd: "C:/work/project",
    text: "Continue",
    threadId: "thread-existing",
    chatId: "chat-1",
  });

  assert.equal(result, "thread-existing");
  assert.deepEqual(methods, ["thread/resume", "turn/start"]);
  assert.equal(server.threadChats.get("thread-existing"), "chat-1");
});

test("server notifications are associated with their companion chat", () => {
  const server = new CodexAppServer();
  server.threadChats.set("thread-1", "chat-1");
  let forwarded;
  server.onEvent = (event) => (forwarded = event);

  server.handleLine(
    JSON.stringify({
      method: "turn/started",
      params: { threadId: "thread-1", turn: { id: "turn-1" } },
    }),
  );

  assert.equal(forwarded.method, "turn/started");
  assert.equal(forwarded.companionChatId, "chat-1");
});

test("approval requests include active item details and validate decisions", () => {
  const server = new CodexAppServer();
  server.threadChats.set("thread-1", "chat-1");
  const item = { id: "item-1", type: "commandExecution", command: ["npm", "test"] };
  server.activeItems.set("thread-1:item-1", item);
  const writes = [];
  server.write = (message) => writes.push(message);
  let forwarded;
  server.onEvent = (event) => (forwarded = event);

  server.handleServerRequest({
    id: 41,
    method: "item/commandExecution/requestApproval",
    params: { threadId: "thread-1", itemId: "item-1" },
  });

  assert.equal(forwarded.method, "companion/approval");
  assert.equal(forwarded.companionChatId, "chat-1");
  assert.equal(forwarded.params.item, item);
  assert.equal(server.resolveApproval(41, "invalid"), false);
  assert.equal(server.resolveApproval(41, "accept"), true);
  assert.deepEqual(writes, [{ id: 41, result: { decision: "accept" } }]);
  assert.equal(server.resolveApproval(41, "decline"), false);
});

test("file change requests without change details are declined automatically", () => {
  const server = new CodexAppServer();
  const writes = [];
  server.write = (message) => writes.push(message);

  server.handleServerRequest({
    id: 9,
    method: "item/fileChange/requestApproval",
    params: { threadId: "thread-1", itemId: "item-1" },
  });

  assert.deepEqual(writes, [{ id: 9, result: { decision: "decline" } }]);
});

test("permission requests only accept a decline response", () => {
  const server = new CodexAppServer();
  const writes = [];
  server.write = (message) => writes.push(message);
  server.approvals.set(7, "item/permissions/requestApproval");

  assert.equal(server.resolveApproval(7, "accept"), false);
  assert.equal(server.resolveApproval(7, "decline"), true);
  assert.deepEqual(writes, [
    { id: 7, result: { permissions: [], scope: "turn" } },
  ]);
});

test("saved threads resume and return current status or per-thread errors", async () => {
  const server = new CodexAppServer();
  server.connect = async () => {};
  server.request = async (method, params) => {
    if (method === "thread/resume" && params.threadId === "broken") {
      throw new Error("resume failed");
    }
    if (method === "thread/read") {
      return { thread: { status: { type: "active", activeFlags: [] } } };
    }
    return {};
  };

  const results = await server.resumeThreads([
    { threadId: "ok", chatId: "chat-ok" },
    { threadId: "broken", chatId: "chat-broken" },
  ]);

  assert.deepEqual(results, [
    { threadId: "ok", status: { type: "active", activeFlags: [] } },
    { threadId: "broken", error: "resume failed" },
  ]);
  assert.equal(server.threadChats.get("ok"), "chat-ok");
  assert.equal(server.threadChats.get("broken"), "chat-broken");
});

test("recent thread history converts user and agent items into local messages", async () => {
  const server = new CodexAppServer();
  server.request = async () => ({
    data: [
      {
        turn: { id: "turn-1" },
        items: [
          { id: "user-1", type: "userMessage", content: [{ type: "text", text: "Hi" }] },
          { id: "answer-1", type: "agentMessage", text: "Hello" },
          { id: "tool-1", type: "commandExecution" },
        ],
      },
    ],
  });

  assert.deepEqual(await server.loadRecentHistory("thread-1"), [
    { id: "user-1", role: "user", kind: "text", text: "Hi", time: "" },
    { id: "answer-1", role: "assistant", kind: "text", text: "Hello", time: "" },
  ]);
});

test("thread discovery imports metadata, status, history, and workspace grouping", async () => {
  const server = new CodexAppServer();
  server.connect = async () => {};
  server.request = async (method, params) => {
    if (method === "thread/list") {
      return {
        data: [
          {
            id: "thread-1",
            cwd: "C:/work/Project",
            name: "Imported conversation",
            preview: "Recent prompt",
            status: { type: "idle" },
          },
        ],
      };
    }
    if (method === "thread/read") {
      return { thread: { cwd: params.threadId === "thread-1" ? "C:/work/Project" : null } };
    }
    if (method === "thread/turns/list") return { data: [] };
    throw new Error(`Unexpected method: ${method}`);
  };

  const [thread] = await server.discoverThreads({ includeAll: true });

  assert.equal(thread.threadId, "thread-1");
  assert.equal(thread.chatId, "codex-thread-1");
  assert.equal(thread.projectName, "Project");
  assert.equal(thread.cwd, "C:/work/Project");
  assert.equal(thread.title, "Imported conversation");
  assert.deepEqual(thread.status, { type: "idle" });
  assert.deepEqual(thread.messages, []);
  assert.equal(server.threadChats.get("thread-1"), thread.chatId);
});

test("workspace grouping is stable and uses a fallback for missing folders", () => {
  const server = new CodexAppServer();
  const first = server.workspaceProject("C:/work/Project");
  const second = server.workspaceProject("C:/work/Project");

  assert.equal(first.id, second.id);
  assert.equal(first.name, "Project");
  assert.deepEqual(server.workspaceProject(null), {
    id: "codex-unassigned",
    name: "Codex chats",
    cwd: null,
  });
});

test("Codex disconnect rejects pending calls and emits a disconnect event", async () => {
  const server = new CodexAppServer();
  let emitted;
  server.onEvent = (event) => (emitted = event);
  let rejectPending;
  const pendingPromise = new Promise((_resolve, reject) => (rejectPending = reject));
  pendingPromise.catch(() => {});
  server.pending.set(1, {
    reject: rejectPending,
    resolve() {},
    timer: setTimeout(() => {}, 10_000),
  });

  server.fail(new Error("server exited"));

  assert.equal(server.pending.size, 0);
  assert.equal(server.ready, null);
  assert.equal(emitted.method, "companion/disconnected");
  assert.equal(emitted.params.message, "server exited");
  await assert.rejects(pendingPromise, /server exited/);
});
