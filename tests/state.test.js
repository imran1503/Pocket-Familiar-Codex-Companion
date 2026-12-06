import test from "node:test";
import assert from "node:assert/strict";
import {
  activeChat,
  addCharacter,
  addMessage,
  addProject,
  createInitialState,
  toggleProject,
  unreadCount,
} from "../src/state.js";

test("initial state selects a chat and keeps several chats available", () => {
  const state = createInitialState();

  assert.equal(activeChat(state).id, "email-fix");
  assert.equal(state.projects[0].chats.length, 3);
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
  const state = createInitialState();
  const next = addMessage(state, "email-fix", {
    id: "message-1",
    role: "user",
    kind: "text",
    text: "Show me the draft",
    time: "10:50",
  });

  assert.equal(activeChat(next).messages.at(-1).text, "Show me the draft");
  assert.equal(
    next.projects[0].chats[1].messages.length,
    state.projects[0].chats[1].messages.length,
  );
  assert.equal(state.projects[0].chats[0].messages.length, 2);
});

test("projects group chats and can be collapsed independently", () => {
  const state = createInitialState();
  const next = toggleProject(state, "pocket-familiar");

  assert.equal(state.projects[0].expanded, true);
  assert.equal(next.projects[0].expanded, false);
  assert.equal(state.projects[0].chats.length, 3);
});

test("adding a project trims its name and preserves existing groups", () => {
  const state = createInitialState();
  const next = addProject(state, "  Portfolio  ", "portfolio");

  assert.equal(next.projects.at(-1).name, "Portfolio");
  assert.equal(next.projects.at(-1).expanded, true);
  assert.deepEqual(next.projects.at(-1).chats, []);
  assert.equal(state.projects.length, 3);
});

test("blank project names are ignored", () => {
  const state = createInitialState();

  assert.equal(addProject(state, "   "), state);
});
