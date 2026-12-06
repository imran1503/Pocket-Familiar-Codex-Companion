import test from "node:test";
import assert from "node:assert/strict";
import {
  activeChat,
  addCharacter,
  addChat,
  addMessage,
  addProject,
  createInitialState,
  toggleProject,
  unreadCount,
} from "../src/state.js";

test("initial state starts without stock projects or chats", () => {
  const state = createInitialState();

  assert.equal(activeChat(state), null);
  assert.deepEqual(state.projects, []);
  assert.equal(unreadCount(state), 0);
});

test("adding a character selects it and preserves existing characters", () => {
  const state = createInitialState();
  const next = addCharacter(state, "  Juniper  ", "custom-test");

  assert.equal(next.characters.length, state.characters.length + 1);
  assert.equal(next.characters.at(-1).name, "Juniper");
  assert.equal(next.activeCharacterId, "custom-test");
  assert.equal(state.characters.length, 2);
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
