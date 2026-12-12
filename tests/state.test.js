import test from "node:test";
import assert from "node:assert/strict";
import {
  activeChat,
  addCharacter,
  addChat,
  addMessage,
  addProject,
  createInitialState,
  allChats,
  appendMessageDelta,
  clearChatMessages,
  familiarStatus,
  markMessageNotSent,
  moveChatToProject,
  replaceChatMessages,
  replaceMessage,
  setChatStatus,
  setChatThreadId,
  setChatTitle,
  toggleProject,
  unreadCount,
} from "../src/state.js";

function stateWithChats() {
  let state = addProject(createInitialState(), "First", "first");
  state = addProject(state, "Second", "second");
  state = addChat(state, "first", "Alpha", "alpha");
  state = addChat(state, "first", "Beta", "beta");
  return state;
}

test("initial state starts without stock projects or chats", () => {
  const state = createInitialState();

  assert.equal(activeChat(state), null);
  assert.deepEqual(state.projects, []);
  assert.equal(unreadCount(state), 0);
  assert.equal(state.activeCharacterId, "codex");
  assert.deepEqual(state.characters[0], {
    id: "codex",
    name: "Codex",
    icon: "⌘",
    color: "codex-black",
    spriteId: "codex",
    asset: null,
  });
});

test("adding a character selects it and preserves existing characters", () => {
  const state = createInitialState();
  const next = addCharacter(state, "  Juniper  ", "custom-test");

  assert.equal(next.characters.length, state.characters.length + 1);
  assert.equal(next.characters.at(-1).name, "Juniper");
  assert.equal(next.characters.at(-1).icon, "⌘");
  assert.equal(next.characters.at(-1).color, "codex-black");
  assert.equal(next.characters.at(-1).spriteId, "codex");
  assert.equal(next.activeCharacterId, "custom-test");
  assert.equal(state.characters.length, 3);
});

test("blank character names are ignored", () => {
  const state = createInitialState();

  assert.equal(addCharacter(state, "   "), state);
});

test("messages are appended only to the addressed chat", () => {
  const withProject = addProject(createInitialState(), "Project", "project");
  const withChat = addChat(withProject, "project", "Chat", "chat");
  const state = addChat(withChat, "project", "Other chat", "other-chat");
  const next = addMessage(state, "chat", {
    id: "message-1",
    role: "user",
    kind: "text",
    text: "Show me the draft",
    time: "10:50",
  });

  assert.equal(next.projects[0].chats[0].messages.at(-1).text, "Show me the draft");
  assert.equal(next.projects[0].chats[1].messages.length, 0);
  assert.equal(activeChat(state).id, "other-chat");
});

test("projects group chats and can be collapsed independently", () => {
  const state = addChat(addProject(createInitialState(), "Project", "project"), "project", "Chat", "chat");
  const next = toggleProject(state, "project");

  assert.equal(state.projects[0].expanded, true);
  assert.equal(next.projects[0].expanded, false);
  assert.equal(state.projects[0].chats.length, 1);
});

test("adding a project trims its name and preserves existing groups", () => {
  const state = createInitialState();
  const next = addProject(state, "  Portfolio  ", "portfolio");

  assert.equal(next.projects.at(-1).name, "Portfolio");
  assert.equal(next.projects.at(-1).expanded, true);
  assert.deepEqual(next.projects.at(-1).chats, []);
  assert.equal(state.projects.length, 0);
});

test("blank project names are ignored", () => {
  const state = createInitialState();

  assert.equal(addProject(state, "   "), state);
});

test("chat selectors return all chats and the selected chat", () => {
  const state = stateWithChats();
  assert.deepEqual(allChats(state).map((chat) => chat.id), ["alpha", "beta"]);
  assert.equal(activeChat(state).id, "beta");
});

test("chat status, thread, title, and delivery error update only the target chat", () => {
  const state = stateWithChats();
  let next = setChatStatus(state, "alpha", "needs-input");
  next = setChatThreadId(next, "alpha", "thread-alpha", "C:/work/alpha");
  next = setChatTitle(next, "alpha", "Updated title");
  next = addMessage(next, "alpha", { id: "user-1", role: "user", text: "hello" });
  next = markMessageNotSent(next, "alpha", "user-1", "Not sent");

  assert.deepEqual(next.projects[0].chats[0], {
    ...state.projects[0].chats[0],
    status: "needs-input",
    threadId: "thread-alpha",
    cwd: "C:/work/alpha",
    title: "Updated title",
    messages: [{ id: "user-1", role: "user", text: "hello", deliveryError: "Not sent" }],
  });
  assert.equal(next.projects[0].chats[1].status, "ready");
  assert.equal(state.projects[0].chats[0].status, "ready");
});

test("streamed message deltas append and completed messages replace by id", () => {
  let state = stateWithChats();
  state = appendMessageDelta(state, "alpha", "answer-1", "Hello");
  state = appendMessageDelta(state, "alpha", "answer-1", " world");
  assert.equal(state.projects[0].chats[0].messages[0].text, "Hello world");

  state = replaceMessage(state, "alpha", "answer-1", {
    text: "Final answer",
    time: "11:20",
  });
  assert.equal(state.projects[0].chats[0].messages.length, 1);
  assert.deepEqual(state.projects[0].chats[0].messages[0], {
    text: "Final answer",
    time: "11:20",
    id: "answer-1",
    role: "assistant",
    kind: "text",
  });
});

test("chat history can be cleared or replaced", () => {
  let state = addMessage(stateWithChats(), "alpha", { id: "old", text: "old" });
  state = replaceChatMessages(state, "alpha", [{ id: "imported", text: "history" }]);
  assert.deepEqual(state.projects[0].chats[0].messages, [{ id: "imported", text: "history" }]);
  state = clearChatMessages(state, "alpha");
  assert.deepEqual(state.projects[0].chats[0].messages, []);
});

test("moving a chat preserves its data and places it in the destination project", () => {
  const state = setChatThreadId(stateWithChats(), "alpha", "thread-alpha");
  const next = moveChatToProject(state, "alpha", "second");

  assert.deepEqual(next.projects[0].chats.map((chat) => chat.id), ["beta"]);
  assert.equal(next.projects[1].expanded, true);
  assert.equal(next.projects[1].chats[0].id, "alpha");
  assert.equal(next.projects[1].chats[0].threadId, "thread-alpha");
  assert.equal(moveChatToProject(state, "missing", "second"), state);
});

test("unread count and familiar status aggregate thread-backed chats", () => {
  let state = stateWithChats();
  state = setChatThreadId(state, "alpha", "thread-alpha");
  state = setChatThreadId(state, "beta", "thread-beta");
  assert.equal(familiarStatus(state), "ready");
  state = setChatStatus(state, "alpha", "needs-input");
  assert.equal(unreadCount(state), 1);
  assert.equal(familiarStatus(state), "needs-input");
  state = setChatStatus(state, "beta", "running");
  assert.equal(familiarStatus(state), "running");
  state = setChatThreadId(state, "alpha", null);
  assert.equal(unreadCount(state), 0);
});
