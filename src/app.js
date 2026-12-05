import {
  activeChat,
  addCharacter,
  addMessage,
  createInitialState,
  unreadCount,
} from "./state.js";

const app = document.querySelector("#app");
let state = createInitialState();
let replyTimer;

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });

const currentCharacter = () =>
  state.characters.find((character) => character.id === state.activeCharacterId) ??
  state.characters[0];

function renderPet(character, small = false) {
  return `<span class="pet-avatar pet-avatar--${escapeHtml(character.color)} ${small ? "pet-avatar--small" : ""}" aria-hidden="true">
    <span class="pet-hair"></span><span class="pet-face"><i></i><i></i></span><span class="pet-bow">${escapeHtml(character.icon)}</span>
  </span>`;
}

function render() {
  if (!state.expanded) {
    app.innerHTML = `<section class="collapsed-wrap">
      <button class="collapsed-pet" data-action="expand" aria-label="Open Pocket Familiar, ${unreadCount(state)} chats need attention">
        ${renderPet(currentCharacter())}
        ${unreadCount(state) ? `<span class="unread-badge">${unreadCount(state)}</span>` : ""}
      </button>
    </section>`;
    return;
  }

  const chat = activeChat(state);
  const character = currentCharacter();
  app.innerHTML = `<section class="window-shell">
    <header class="topbar">
      <div class="brand-mark">✦</div>
      <div class="brand-copy"><strong>Pocket Familiar</strong><span>CODEX COMPANION</span></div>
      <span class="preview-pill"><i></i> Sample chats</span>
      <button class="icon-button topbar-button" data-action="collapse" aria-label="Collapse to pet" title="Collapse to pet">−</button>
      <button class="icon-button topbar-button close-button" data-action="quit" aria-label="Quit companion" title="Quit companion">×</button>
    </header>
    <div class="workspace">
      <aside class="sidebar">
        <div class="sidebar-heading"><span>CHATS <b>${state.chats.length}</b></span><button class="icon-button add-chat" data-action="new-chat" aria-label="New chat" title="New chat">＋</button></div>
        <nav class="chat-list" aria-label="Codex chats">
          ${state.chats
            .map(
              (
                item,
              ) => `<button class="chat-item ${item.id === state.activeChatId ? "is-active" : ""}" data-chat="${escapeHtml(item.id)}">
            <span class="status-dot status-dot--${escapeHtml(item.status)}"></span><span class="chat-item-copy"><strong>${escapeHtml(item.title)}</strong><small>${item.status === "working" ? "Working now" : item.status === "waiting" ? "Needs your attention" : "Completed"}</small></span><time>${escapeHtml(item.updated)}</time>
          </button>`,
            )
            .join("")}
        </nav>
        <div class="sidebar-bottom">
          <button class="character-switcher" data-action="settings">
            ${renderPet(character, true)}<span><small>YOUR FAMILIAR</small><strong>${escapeHtml(character.name)}</strong></span><span class="chevron">⌄</span>
          </button>
          <button class="settings-link" data-action="settings"><span>⚙</span> Character settings</button>
          <div class="account-row"><span class="account-avatar">W</span><span><strong>Desktop preview</strong><small>Sample task data</small></span><span class="more">···</span></div>
        </div>
      </aside>
      <section class="conversation" aria-label="Conversation">
        <div class="conversation-header">
          <div><div class="eyebrow">SAMPLE CODEX TASK</div><h1>${escapeHtml(chat?.title ?? "New Codex chat")}</h1></div>
          <div class="task-status task-status--${chat?.status ?? "waiting"}"><i></i>${chat?.status === "working" ? "Working" : chat?.status === "done" ? "Complete" : "Waiting"}</div>
        </div>
        <div class="messages" id="messages">
          ${(chat?.messages ?? []).map(renderMessage).join("")}
          <div class="preview-note"><span>✦</span> Sample content · Codex connection is not wired yet</div>
        </div>
        <form class="composer" id="composer">
          <textarea name="prompt" rows="1" placeholder="Preview the chat flow…" aria-label="Preview chat message"></textarea>
          <div class="composer-footer"><span><span class="composer-spark">✧</span> This draft uses sample replies</span><button class="send-button" type="submit" aria-label="Send preview message">↑</button></div>
        </form>
        <footer class="window-foot"><span>POCKET FAMILIAR <b>·</b> DESKTOP PREVIEW</span><button data-action="simulate">Simulate task update <span>↗</span></button></footer>
      </section>
      <aside class="familiar-rail">
        <div class="rail-orbit"></div>
        ${renderPet(character)}
        <span class="rail-star star-one">✧</span><span class="rail-star star-two">✦</span>
        <div class="rail-card"><span class="tiny-label">RIGHT HERE</span><strong>${escapeHtml(character.name)}</strong><span class="rail-subtitle">staying with your work</span><button data-action="settings">Change familiar <span>→</span></button></div>
        <div class="rail-status"><span class="pulse"></span> ${chat?.status === "working" ? "Keeping an eye on this task" : "Ready for your next task"}</div>
      </aside>
    </div>
    ${state.settingsOpen ? renderSettings() : ""}
  </section>`;

  const messages = document.querySelector("#messages");
  messages.scrollTop = messages.scrollHeight;
}

function renderMessage(message) {
  const roleLabel = message.role === "user" ? "YOU" : "CODEX SAMPLE";
  if (message.kind === "progress") {
    return `<article class="progress-card"><div class="progress-icon">◌</div><div><small>${roleLabel} <span>· ${escapeHtml(message.time)}</span></small><p>${escapeHtml(message.text)}</p></div><span class="progress-dots">•••</span></article>`;
  }
  return `<article class="message message--${escapeHtml(message.role)}">
    ${message.role === "assistant" ? `<span class="message-avatar">✦</span>` : `<span class="message-avatar message-avatar--user">W</span>`}
    <div class="message-body"><div class="message-meta"><strong>${roleLabel}</strong><time>${escapeHtml(message.time)}</time></div><p>${escapeHtml(message.text)}</p></div>
  </article>`;
}

function renderSettings() {
  return `<div class="modal-scrim" data-action="close-settings"><section class="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" data-modal>
    <button class="icon-button modal-close" data-action="close-settings" aria-label="Close settings">×</button>
    <div class="eyebrow">MAKE IT YOURS</div><h2 id="settings-title">Choose your familiar</h2><p class="settings-intro">Switch the look anytime. Your Codex chats stay right where they are.</p>
    <div class="character-grid">${state.characters
      .map(
        (
          character,
        ) => `<button class="character-card ${character.id === state.activeCharacterId ? "is-selected" : ""}" data-character="${escapeHtml(character.id)}">
      ${renderPet(character)}<span class="character-name">${escapeHtml(character.name)}</span><span class="character-tag">${character.id.startsWith("custom-") ? "CUSTOM DESIGN" : "CHARACTER PRESET"}</span>${character.id === state.activeCharacterId ? `<span class="selected-check">✓</span>` : ""}
    </button>`,
      )
      .join("")}
      <button class="character-card add-character" data-action="add-character"><span class="add-character-icon">＋</span><span class="character-name">Create a familiar</span><span class="character-tag">ADD A NEW DESIGN</span></button>
    </div>
    <div class="settings-foot"><span>Art import and animation controls come later.</span><button data-action="close-settings">Done</button></div>
  </section></div>`;
}

function clockTime() {
  return new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(
    new Date(),
  );
}

function updateState(nextState) {
  state = nextState;
  render();
}

async function setExpanded(expanded) {
  updateState({ ...state, expanded });
  await window.companion.setExpanded(expanded);
}

app.addEventListener("click", async (event) => {
  const actionTarget = event.target.closest("[data-action]");
  const chatTarget = event.target.closest("[data-chat]");
  const characterTarget = event.target.closest("[data-character]");

  if (chatTarget) {
    updateState({ ...state, activeChatId: chatTarget.dataset.chat });
    return;
  }
  if (characterTarget) {
    updateState({
      ...state,
      activeCharacterId: characterTarget.dataset.character,
      settingsOpen: false,
    });
    return;
  }
  if (!actionTarget) return;

  const action = actionTarget.dataset.action;
  if (action === "expand") await setExpanded(true);
  if (action === "collapse") await setExpanded(false);
  if (action === "quit") await window.companion.quit();
  if (action === "settings") updateState({ ...state, settingsOpen: true });
  if (action === "close-settings") {
    if (event.target.closest("[data-modal]") && !event.target.closest("button")) return;
    updateState({ ...state, settingsOpen: false });
  }
  if (action === "add-character") {
    const name = window.prompt("Name your familiar");
    if (name) updateState({ ...addCharacter(state, name), settingsOpen: true });
  }
  if (action === "new-chat") {
    const id = `chat-${Date.now()}`;
    updateState({
      ...state,
      activeChatId: id,
      chats: [
        { id, title: "New Codex chat", status: "waiting", updated: "now", messages: [] },
        ...state.chats,
      ],
    });
  }
  if (action === "simulate") {
    const chat = activeChat(state);
    if (!chat) return;
    updateState(
      addMessage(state, chat.id, {
        id: `progress-${Date.now()}`,
        role: "assistant",
        kind: "progress",
        text: "Updated files and checking the result",
        time: clockTime(),
      }),
    );
  }
});

app.addEventListener("submit", (event) => {
  if (event.target.id !== "composer") return;
  event.preventDefault();
  const input = event.target.elements.prompt;
  const text = input.value.trim();
  const chat = activeChat(state);
  if (!text || !chat) return;

  const chatId = chat.id;
  const sentState = addMessage(state, chatId, {
    id: `user-${Date.now()}`,
    role: "user",
    kind: "text",
    text,
    time: clockTime(),
  });
  updateState({
    ...sentState,
    chats: sentState.chats.map((item) =>
      item.id === chatId ? { ...item, status: "working", updated: "now" } : item,
    ),
  });
  clearTimeout(replyTimer);
  replyTimer = setTimeout(() => {
    const responseState = addMessage(state, chatId, {
      id: `reply-${Date.now()}`,
      role: "assistant",
      kind: "text",
      text: "This desktop preview shows how a Codex reply can appear here. Real Codex task updates are the next integration step.",
      time: clockTime(),
    });
    updateState(responseState);
  }, 500);
});

render();
