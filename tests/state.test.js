import test from "node:test";
import assert from "node:assert/strict";
import {
  activeChat,
  addCharacter,
  addMessage,
  createInitialState,
  unreadCount,
} from "../src/state.js";

test("initial state selects a chat and keeps several chats available", () => {
  const state = createInitialState();

  assert.equal(activeChat(state).id, "settings-polish");
  assert.equal(state.chats.length, 3);
  assert.equal(unreadCount(state), 1);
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
  const next = addMessage(state, "settings-polish", {
    id: "message-1",
    role: "user",
    kind: "text",
    text: "Show me the draft",
    time: "10:50",
  });

  assert.equal(activeChat(next).messages.at(-1).text, "Show me the draft");
  assert.equal(next.chats[1].messages.length, state.chats[1].messages.length);
  assert.equal(state.chats[0].messages.length, 2);
});
