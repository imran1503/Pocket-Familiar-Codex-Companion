import {
  activeChat,
  addCharacter,
  addMessage,
  addProject,
  createInitialState,
  toggleProject,
  unreadCount,
} from "./state.js";

const app = document.querySelector("#app");
const STORAGE_KEY = "pocket-familiar-state-v1";
let state = restoreState();
let replyTimer;

function restoreState() {
  const initial = createInitialState();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!saved || !Array.isArray(saved.projects)) return initial;

    const sampleChatsByProject = new Map(
      initial.projects.map((project) => [project.id, project.chats]),
    );
    const projects = saved.projects
      .filter(
        (project) =>
          project && typeof project.id === "string" && typeof project.name === "string",
      )
      .map((project) => {
        // Older saved state persisted project groups without their chats.
        const chats = Array.isArray(project.chats)
          ? project.chats
          : sampleChatsByProject.get(project.id) ?? [];
        return {
          ...project,
          expanded: Boolean(project.expanded),
          chats: chats.filter(
            (chat) => chat && typeof chat.id === "string" && typeof chat.title === "string",
          ),
        };
      });

    if (!projects.length) return initial;
    const chats = projects.flatMap((project) => project.chats);

    return {
      ...initial,
      ...saved,
      expanded: true,
      settingsOpen: false,
      projects,
      activeChatId: chats.some((chat) => chat.id === saved.activeChatId)
        ? saved.activeChatId
        : chats[0]?.id ?? null,
      characters: Array.isArray(saved.characters) ? saved.characters : initial.characters,
    };
  } catch {
    return initial;
  }
}

function persistState(nextState) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        projects: nextState.projects,
        activeChatId: nextState.activeChatId,
        activeCharacterId: nextState.activeCharacterId,
        characters: nextState.characters,
      }),
    );
  } catch {
    // Keep the companion usable if local storage is unavailable.
  }
}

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

const statusLabel = (status) =>
  ({ "needs-input": "Needs input", ready: "Ready", running: "Running" })[status] ??
  "Ready";

function renderCharacter(character, className = "") {
  if (character.asset) {
    return `<img class="familiar-art ${className}" src="${escapeHtml(character.asset)}" alt="${escapeHtml(character.name)}" draggable="false" />`;
  }
  return `<span class="familiar-fallback ${className}" aria-label="${escapeHtml(character.name)}">${escapeHtml(character.icon)}</span>`;
}

function renderProject(project) {
  const chats = project.chats ?? [];
  const attentionCount = chats.filter((item) => item.status === "needs-input").length;
  return `<section class="project-group">
    <button class="project-row" data-project-toggle="${escapeHtml(project.id)}" aria-expanded="${project.expanded}">
      <span class="project-chevron" aria-hidden="true">›</span>
      <span class="project-folder" aria-hidden="true">▰</span>
      <span class="project-name">${escapeHtml(project.name)}</span>
      ${attentionCount ? `<span class="project-attention" aria-label="${attentionCount} chats need input">${attentionCount}</span>` : ""}
    </button>
    ${
      project.expanded
        ? `<div class="project-chats" role="group" aria-label="Chats in ${escapeHtml(project.name)}">
      ${chats.length ? chats.map(renderChatRow).join("") : `<p class="empty-project">No chats yet</p>`}
    </div>`
        : ""
    }
  </section>`;
}

function renderChatRow(item) {
  return `<button class="chat-row project-chat ${item.id === state.activeChatId ? "is-active" : ""}" data-chat="${escapeHtml(item.id)}">
    <span class="chat-status-dot status-${escapeHtml(item.status)}"></span>
    <span class="chat-type-icon" aria-hidden="true">${escapeHtml(item.icon ?? "◇")}</span>
    <span class="chat-row-copy"><strong>${escapeHtml(item.title)}</strong></span>
    <span class="chat-state chat-state--${escapeHtml(item.status)}">${escapeHtml(statusLabel(item.status))}</span>
  </button>`;
}

function render() {
  if (!state.expanded) {
    app.innerHTML = `<section class="collapsed-wrap">
      <button class="collapsed-pet" data-action="expand" aria-label="Open Pocket Familiar, ${unreadCount(state)} chats need attention">
        <span class="pet-sparkle pet-sparkle--one" aria-hidden="true">✦</span>
        <span class="pet-sparkle pet-sparkle--two" aria-hidden="true">✧</span>
        <span class="pet-stage">${renderCharacter(currentCharacter(), "collapsed-art")}</span>
        ${unreadCount(state) ? `<span class="unread-badge">${unreadCount(state)}</span>` : ""}
      </button>
    </section>`;
    return;
  }

  const chat = activeChat(state);
  const character = currentCharacter();
  app.innerHTML = `<section class="window-shell">
    <header class="ornament-bar">
      <span class="torii-mark" aria-hidden="true">⛩</span>
      <span class="blossom blossom-left" aria-hidden="true">✿　❀</span>
      <span class="raiden-crest" aria-hidden="true">雷</span>
      <span class="blossom blossom-right" aria-hidden="true">❀　✿</span>
      <div class="window-controls">
        <button data-action="collapse" aria-label="Collapse to familiar" title="Collapse to familiar">−</button>
        <button data-action="maximize" aria-label="Maximize window" title="Maximize window">□</button>
        <button data-action="quit" aria-label="Close companion" title="Close companion">×</button>
      </div>
    </header>
    <div class="app-layout">
      <aside class="chat-sidebar">
        <div class="projects-heading"><h1>Projects</h1><button data-action="add-project" aria-label="Create project" title="Create project">＋</button></div>
        <nav class="project-list" aria-label="Projects">
          ${state.projects.map(renderProject).join("")}
        </nav>
        <div class="sidebar-flourish" aria-hidden="true">◌</div>
        ${renderCharacter(character, "sidebar-character")}
        <button class="settings-link" data-action="settings" aria-label="Character settings" title="Character settings">⚙</button>
      </aside>
      <main class="conversation">
        <section class="messages" id="messages" aria-label="Conversation">
          ${(chat?.messages ?? []).map(renderMessage).join("")}
          <p class="preview-note">Sample conversation · Codex is not connected yet</p>
        </section>
        <form class="composer" id="composer">
          <textarea name="prompt" rows="1" placeholder="Type a message…" aria-label="Preview message"></textarea>
          <button class="send-button" type="submit" aria-label="Send preview message">➤</button>
        </form>
      </main>
    </div>
    ${state.projectDialogOpen ? renderNewProjectDialog() : ""}
    ${state.settingsOpen ? renderSettings() : ""}
  </section>`;

  const messages = document.querySelector("#messages");
  messages.scrollTop = messages.scrollHeight;
}

function renderMessage(message) {
  if (message.kind === "progress") {
    return `<article class="progress-message"><span class="progress-dot"></span><div><small>${escapeHtml(message.time)}</small><p>${escapeHtml(message.text)}</p></div><span class="progress-spinner" aria-hidden="true">◌</span></article>`;
  }

  if (message.role === "user") {
    return `<article class="message message--user"><span class="user-avatar" aria-hidden="true">●</span><div class="user-bubble">${escapeHtml(message.text)}</div></article>`;
  }

  return `<article class="answer-card"><span class="answer-crest" aria-hidden="true">✿</span><div class="answer-content"><small>POCKET FAMILIAR <time>${escapeHtml(message.time)}</time></small><p>${escapeHtml(message.text)}</p></div><span class="answer-blossoms" aria-hidden="true">✿<br />❀</span></article>`;
}

function renderSettings() {
  return `<div class="modal-scrim" data-action="close-settings"><section class="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" data-modal>
    <button class="modal-close" data-action="close-settings" aria-label="Close settings">×</button>
    <div class="modal-eyebrow">POCKET FAMILIAR</div><h2 id="settings-title">Choose your familiar</h2>
    <p class="settings-intro">Your familiar stays with every chat. Switch designs whenever you like.</p>
    <div class="character-grid">${state.characters
      .map(
        (
          item,
        ) => `<button class="character-card ${item.id === state.activeCharacterId ? "is-selected" : ""}" data-character="${escapeHtml(item.id)}">
          ${renderCharacter(item, "character-art")}<strong>${escapeHtml(item.name)}</strong>${item.id === state.activeCharacterId ? `<span class="selected-check">✓</span>` : ""}
        </button>`,
      )
      .join("")}
      <button class="character-card add-character" data-action="add-character"><span class="add-character-icon">＋</span><strong>Create a familiar</strong></button>
    </div>
    <div class="settings-foot"><span>More character designs can be added later.</span><button data-action="close-settings">Done</button></div>
  </section></div>`;
}

function renderNewProjectDialog() {
  return `<div class="modal-scrim" data-action="close-project-dialog">
    <section class="settings-modal project-dialog" role="dialog" aria-modal="true" aria-labelledby="new-project-title" data-modal>
      <button class="modal-close" data-action="close-project-dialog" aria-label="Close">×</button>
      <div class="modal-eyebrow">PROJECTS</div>
      <h2 id="new-project-title">New project</h2>
      <form id="new-project-form">
        <label class="project-name-label" for="project-name">Project name</label>
        <input id="project-name" name="name" type="text" maxlength="60" autocomplete="off" required />
        <div class="settings-foot project-dialog-actions">
          <button type="button" data-action="close-project-dialog">Cancel</button>
          <button type="submit">Create project</button>
        </div>
      </form>
    </section>
  </div>`;
}

function clockTime() {
  return new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(
    new Date(),
  );
}

function updateState(nextState) {
  state = nextState;
  persistState(state);
  render();
}

async function setExpanded(expanded) {
  updateState({ ...state, expanded });
  await window.companion.setExpanded(expanded);
}

app.addEventListener("click", async (event) => {
  const actionTarget = event.target.closest("[data-action]");
  const chatTarget = event.target.closest("[data-chat]");
  const projectTarget = event.target.closest("[data-project-toggle]");
  const characterTarget = event.target.closest("[data-character]");

  if (projectTarget) {
    updateState(toggleProject(state, projectTarget.dataset.projectToggle));
    return;
  }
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
  if (action === "maximize") await window.companion.toggleMaximize();
  if (action === "quit") await window.companion.quit();
  if (action === "settings") updateState({ ...state, settingsOpen: true });
  if (action === "add-project") {
    updateState({ ...state, projectDialogOpen: true });
  }
  if (action === "close-project-dialog") {
    const modalCloseButton = event.target
      .closest('[data-action="close-project-dialog"]')
      ?.closest("[data-modal]");
    if (event.target.closest("[data-modal]") && !modalCloseButton) return;
    updateState({ ...state, projectDialogOpen: false });
  }
  if (action === "close-settings") {
    if (event.target.closest("[data-modal]") && !event.target.closest("button")) return;
    updateState({ ...state, settingsOpen: false });
  }
  if (action === "add-character") {
    const name = window.prompt("Name your familiar");
    if (name) updateState({ ...addCharacter(state, name), settingsOpen: true });
  }
});

app.addEventListener("submit", (event) => {
  if (event.target.id === "new-project-form") {
    event.preventDefault();
    const name = event.target.elements.name.value;
    updateState({ ...addProject(state, name), projectDialogOpen: false });
    return;
  }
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
  updateState(sentState);
  clearTimeout(replyTimer);
  replyTimer = setTimeout(() => {
    const responseState = addMessage(state, chatId, {
      id: `reply-${Date.now()}`,
      role: "assistant",
      kind: "text",
      text: "This is still sample content. The Codex connection will stream real replies into this panel.",
      time: clockTime(),
    });
    updateState(responseState);
  }, 500);
});

window.companion.onCollapsed(() => updateState({ ...state, expanded: false }));

render();
