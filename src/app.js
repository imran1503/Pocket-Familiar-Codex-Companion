import {
  activeChat,
  appendMessageDelta,
  addCharacter,
  addChat,
  addMessage,
  addProject,
  clearChatMessages,
  characterPresets,
  createInitialState,
  familiarStatus,
  markMessageNotSent,
  moveChatToProject,
  replaceMessage,
  replaceChatMessages,
  setChatStatus,
  setChatThreadId,
  setChatTitle,
  toggleProject,
  unreadCount,
} from "./state.js";

const app = document.querySelector("#app");
const STORAGE_KEY = "pocket-familiar-state-v1";
const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_ATTACHMENTS = 4;
let state = restoreState();
let connectionNotice = "";
let connectionActionProjectId = null;
let pendingApproval = null;
let isSyncingCodex = true;
let collapsedPetDrag = null;
let pendingImageAttachments = [];
let characterDialogOpen = false;
let petCatalogOpen = false;
let petCatalog = [];
let petCatalogQuery = "";
let petCatalogVisibleCount = 36;
let petCatalogMessage = "";
let composerMenuOpen = false;
let creditsOpen = false;

function restoreState() {
  const initial = createInitialState();
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!saved || !Array.isArray(saved.projects)) return initial;

    const stockChatIds = new Set(["email-fix", "weekly-plan", "research"]);
    const stockProjectIds = new Set(["pocket-familiar", "dmv-project", "linkedin"]);
    const projects = saved.projects
      .filter(
        (project) =>
          project && typeof project.id === "string" && typeof project.name === "string",
      )
      .map((project) => {
        const chats = Array.isArray(project.chats) ? project.chats : [];
        return {
          ...project,
          expanded: Boolean(project.expanded),
          visible: project.visible !== false,
          chats: chats.filter(
            (chat) =>
              chat &&
              typeof chat.id === "string" &&
              typeof chat.title === "string" &&
              (chat.threadId || !stockChatIds.has(chat.id)),
          ),
        };
      })
      .filter(
        (project) =>
          !stockProjectIds.has(project.id) || project.cwd || project.chats.length > 0,
      );

    const chats = projects.flatMap((project) => project.chats);
    const savedCharacters = Array.isArray(saved.characters)
      ? saved.characters.filter((character) => character && typeof character.id === "string")
      : initial.characters;
    const characters = [
      ...initial.characters.map((preset) => {
        const savedPreset = savedCharacters.find((character) => character.id === preset.id);
        return savedPreset ? { ...savedPreset, ...preset } : preset;
      }),
      ...savedCharacters.filter(
        (character) => !initial.characters.some((preset) => preset.id === character.id),
      ),
    ];

    return {
      ...initial,
      ...saved,
      expanded: false,
      settingsOpen: false,
      projectVisibilityOpen: false,
      projects,
      activeChatId: chats.some((chat) => chat.id === saved.activeChatId)
        ? saved.activeChatId
        : (chats[0]?.id ?? null),
      characters,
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
        projects: nextState.projects.map((project) => ({
          ...project,
          chats: (project.chats ?? []).map((chat) => ({
            ...chat,
            messages: (chat.messages ?? []).map((message) => ({
              ...message,
              ...(message.attachments
                ? {
                    attachments: message.attachments.map(({ name, mimeType }) => ({
                      name,
                      mimeType,
                    })),
                  }
                : {}),
            })),
          })),
        })),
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
const familiarSpriteClasses = {
  codex: "codex",
  raiden: "raiden",
  navia: "navia",
};

const statusLabel = (status) =>
  ({ "needs-input": "Needs input", ready: "Ready", running: "Running" })[status] ??
  "Ready";

function renderCharacter(character, className = "") {
  const spriteClass = familiarSpriteClasses[character.spriteId];
  if (spriteClass) {
    return `<span class="familiar-art familiar-sprite familiar-sprite--${spriteClass} ${className}" role="img" aria-label="${escapeHtml(character.name)}"></span>`;
  }
  if (character.spriteId === "imported" && character.asset) {
    const rows = Math.min(16, Math.max(6, Number(character.spriteRows) || 9));
    return `<span class="familiar-art familiar-sprite familiar-sprite-imported ${className}" data-pet-asset="${escapeHtml(character.asset)}" data-pet-rows="${rows}" role="img" aria-label="${escapeHtml(character.name)}"></span>`;
  }
  if (character.asset) {
    return `<img class="familiar-art ${className}" src="${escapeHtml(character.asset)}" alt="${escapeHtml(character.name)}" draggable="false" />`;
  }
  return `<span class="familiar-fallback familiar-fallback--${escapeHtml(character.color ?? "plum-gold")} ${className}" aria-label="${escapeHtml(character.name)}">${escapeHtml(character.icon)}</span>`;
}

function renderProject(project) {
  const chats = project.chats ?? [];
  const attentionCount = chats.filter((item) => item.status === "needs-input").length;
  return `<section class="project-group">
    <div class="project-heading-row">
      <button class="project-row" data-project-toggle="${escapeHtml(project.id)}" aria-expanded="${project.expanded}">
        <span class="project-chevron" aria-hidden="true">›</span>
        <span class="project-folder" aria-hidden="true">▰</span>
        <span class="project-name">${escapeHtml(project.name)}</span>
        ${attentionCount ? `<span class="project-attention" aria-label="${attentionCount} chats need input">${attentionCount}</span>` : ""}
      </button>
      <button class="project-new-chat-button" data-project-new-chat="${escapeHtml(project.id)}" aria-label="New chat" title="New chat in ${escapeHtml(project.name)}">＋</button>
      <button class="project-folder-button" data-project-folder="${escapeHtml(project.id)}" aria-label="Choose project folder" title="${project.cwd ? escapeHtml(project.cwd) : "Choose project folder"}">⌂</button>
    </div>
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
  return `<button class="chat-row project-chat ${item.id === state.activeChatId ? "is-active" : ""}" data-chat="${escapeHtml(item.id)}" title="${escapeHtml(item.title)}" aria-label="${escapeHtml(item.title)}, ${escapeHtml(statusLabel(item.status))}">
    <span class="chat-status-dot status-${escapeHtml(item.status)}"></span>
    <span class="chat-type-icon" aria-hidden="true">${escapeHtml(item.icon ?? "◇")}</span>
    <span class="chat-row-copy"><strong>${escapeHtml(item.title)}</strong></span>
    <span class="chat-state chat-state--${escapeHtml(item.status)}">${escapeHtml(statusLabel(item.status))}</span>
  </button>`;
}

function render() {
  const projectListScrollTop = document.querySelector(".project-list")?.scrollTop ?? null;
  const visibilityListScrollTop =
    document.querySelector(".project-visibility-list")?.scrollTop ?? null;
  const status = familiarStatus(state);
  if (!state.expanded) {
    app.innerHTML = `<section class="collapsed-wrap">
      <button class="collapsed-pet familiar-status--${status}" data-action="expand" aria-label="Open Pocket Familiar. ${statusLabel(status)} across projects. ${unreadCount(state)} chats need attention." title="${statusLabel(status)} across projects · Drag to move · Click to open">
        <span class="pet-status-indicator pet-status-indicator--${status}" aria-hidden="true">${status === "ready" ? "✓" : status === "running" ? "•" : "!"}</span>
        <span class="pet-stage">${renderCharacter(currentCharacter(), "collapsed-art")}</span>
        ${unreadCount(state) ? `<span class="unread-badge">${unreadCount(state)}</span>` : ""}
      </button>
    </section>`;
    applyImportedPetStyles();
    return;
  }

  const chat = activeChat(state);
  const character = currentCharacter();
  const project = state.projects.find((item) =>
    item.chats?.some((entry) => entry.id === chat?.id),
  );
  app.innerHTML = `<section class="window-shell">
    <header class="ornament-bar">
      <div class="toolbar-project" title="${escapeHtml(project?.name ?? "Pocket Familiar")}">${escapeHtml(project?.name ?? "Pocket Familiar")}</div>
      <div class="window-controls">
        <button data-action="collapse" aria-label="Collapse to familiar" title="Collapse to familiar">−</button>
        <button data-action="maximize" aria-label="Maximize window" title="Maximize window">□</button>
        <button data-action="quit" aria-label="Close companion" title="Close companion">×</button>
      </div>
    </header>
    <div class="app-layout">
      <aside class="chat-sidebar">
        <div class="projects-heading"><h1>Projects</h1><div class="projects-actions"><button class="project-visibility-button" data-action="open-project-visibility" aria-label="Choose visible projects" title="Choose visible projects"><svg viewBox="0 0 384 512" aria-hidden="true"><path d="M192 32c-35.3 0-64 28.7-64 64s28.7 64 64 64 64-28.7 64-64-28.7-64-64-64zm0 160c-35.3 0-64 28.7-64 64s28.7 64 64 64 64-28.7 64-64-28.7-64-64-64zm0 160c-35.3 0-64 28.7-64 64s28.7 64 64 64 64-28.7 64-64-28.7-64-64-64z" /></svg></button><button class="project-add-button" data-action="add-project" aria-label="Create project" title="Create project"><svg viewBox="0 0 384 512" aria-hidden="true"><path d="M64 64C28.7 64 0 92.7 0 128v256c0 35.3 28.7 64 64 64h256c35.3 0 64-28.7 64-64V128c0-35.3-28.7-64-64-64H64zm128 96c13.3 0 24 10.7 24 24v48h48c13.3 0 24 10.7 24 24s-10.7 24-24 24h-48v48c0 13.3-10.7 24-24 24s-24-10.7-24-24v-48H120c-13.3 0-24-10.7-24-24s10.7-24 24-24h48v-48c0-13.3 10.7-24 24-24z" /></svg></button></div></div>
        <nav class="project-list" aria-label="Projects">
          ${
            state.projects.some((project) => project.visible !== false)
              ? state.projects
                  .filter((project) => project.visible !== false)
                  .map(renderProject)
                  .join("")
              : `<div class="empty-project-list">${state.projects.length ? "No visible projects." : isSyncingCodex ? "Loading your Codex chats…" : "No projects or Codex chats found yet."}<button data-action="open-project-visibility">Choose projects</button></div>`
          }
        </nav>
        <div class="sidebar-footer">
          <div class="sidebar-pet-wrap">
            ${renderCharacter(character, `sidebar-character familiar-status--${status}`)}
            <span class="pet-status-indicator pet-status-indicator--${status}" role="status" aria-live="polite" aria-label="${statusLabel(status)}" title="${statusLabel(status)}">${status === "ready" ? "✓" : status === "running" ? "•" : "!"}</span>
          </div>
          <button class="settings-link" data-action="settings" aria-label="Character settings" title="Character settings">⚙</button>
        </div>
      </aside>
      <main class="conversation">
        <section class="messages" id="messages" aria-label="Conversation">
          ${(chat?.messages ?? []).map(renderMessage).join("")}
          ${chat?.preview && !chat?.messages?.length ? `<p class="preview-note">${escapeHtml(chat.preview)}</p>` : ""}
          ${chat?.threadId ? "" : `<p class="preview-note">Sample preview · Choose a project folder to start Codex</p>`}
        </section>
        ${connectionNotice ? `<div class="connection-notice" role="status"><span>${escapeHtml(connectionNotice)}</span>${connectionActionProjectId ? `<button data-new-chat-after-error="${escapeHtml(connectionActionProjectId)}">New companion chat</button>` : ""}</div>` : ""}
        ${pendingApproval ? renderApproval(pendingApproval) : ""}
        <form class="composer" id="composer">
          ${pendingImageAttachments.length ? `<div class="composer-attachments" aria-label="Attached images">${pendingImageAttachments.map((image) => `<div class="composer-attachment"><img src="${escapeHtml(image.dataUrl)}" alt="${escapeHtml(image.name)}" title="${escapeHtml(image.name)}" /><button type="button" data-remove-image="${escapeHtml(image.id)}" aria-label="Remove ${escapeHtml(image.name)}">×</button></div>`).join("")}</div>` : ""}
          <div class="composer-controls">
            <input id="image-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
            <div class="composer-add-wrap">
              <button class="composer-add-button" type="button" data-action="toggle-composer-menu" aria-label="Add files or open project folder" aria-expanded="${composerMenuOpen}" title="Add files or open project folder"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3.5v13M3.5 10h13" /></svg></button>
              ${composerMenuOpen ? `<div class="composer-menu" role="menu">
                <button type="button" role="menuitem" data-action="attach-image">Attach images</button>
                <button type="button" role="menuitem" data-action="project-files" data-project-files="${escapeHtml(project?.id ?? "")}" ${project ? "" : "disabled"}>${project?.cwd ? "Open project folder" : "Choose project folder"}</button>
              </div>` : ""}
            </div>
            <textarea name="prompt" rows="1" placeholder="Message Codex…" aria-label="Message Codex"></textarea>
            <button class="send-button" type="submit" aria-label="Send message to Codex" ${project ? "" : "disabled"}>➤</button>
          </div>
        </form>
      </main>
    </div>
    ${state.projectDialogOpen ? renderNewProjectDialog() : ""}
    ${state.projectVisibilityOpen ? renderProjectVisibilityDialog() : ""}
    ${state.settingsOpen ? renderSettings() : ""}
    ${petCatalogOpen ? renderPetCatalogDialog() : ""}
    ${characterDialogOpen ? renderCharacterDialog() : ""}
    ${creditsOpen ? renderArtworkCredits() : ""}
  </section>`;

  applyImportedPetStyles();
  const messages = document.querySelector("#messages");
  messages.scrollTop = messages.scrollHeight;
  if (projectListScrollTop !== null) {
    document.querySelector(".project-list").scrollTop = projectListScrollTop;
  }
  if (visibilityListScrollTop !== null) {
    document.querySelector(".project-visibility-list").scrollTop =
      visibilityListScrollTop;
  }
}

function applyImportedPetStyles() {
  for (const element of app.querySelectorAll("[data-pet-asset]")) {
    const assetUrl = element.dataset.petAsset;
    if (!assetUrl?.startsWith("file://")) continue;
    const rows = Math.min(16, Math.max(6, Number(element.dataset.petRows) || 9));
    element.style.backgroundImage = `url("${assetUrl.replaceAll('"', "%22")}")`;
    element.style.setProperty("--sprite-sheet-rows", `${rows * 100}%`);
  }
}

function renderApproval(approval) {
  const isPermission = approval.approvalMethod === "item/permissions/requestApproval";
  const isFileChange = approval.approvalMethod === "item/fileChange/requestApproval";
  const detail = isPermission
    ? (approval.reason ?? "Codex requested additional project permissions.")
    : isFileChange
      ? (approval.reason ?? "Codex proposed these project file changes:")
      : approval.networkApprovalContext
        ? `Network access requested for ${approval.networkApprovalContext.host ?? "a remote host"}.`
        : approval.command
          ? `Run: ${Array.isArray(approval.command) ? approval.command.join(" ") : approval.command}`
          : (approval.reason ?? "Codex requested approval for a project action.");
  const fileChanges = isFileChange
    ? (approval.item?.changes ?? [])
        .map(
          (change) =>
            `<pre><strong>${escapeHtml(change.kind ?? "change")} · ${escapeHtml(change.path)}</strong>\n${escapeHtml(change.diff ?? "")}</pre>`,
        )
        .join("")
    : "";
  return `<section class="codex-approval" role="dialog" aria-label="Codex approval request">
    <strong>Codex needs your approval</strong><p>${escapeHtml(detail)}</p>${fileChanges}
    <div><button data-approval="decline">Decline</button>${isPermission ? "" : `<button data-approval="accept">Approve</button>`}</div>
  </section>`;
}

function renderMessage(message) {
  if (message.kind === "progress") {
    return `<article class="progress-message"><span class="progress-dot"></span><div><small>${escapeHtml(message.time)}</small><p>${escapeHtml(message.text)}</p></div><span class="progress-spinner" aria-hidden="true">◌</span></article>`;
  }

  if (message.role === "user") {
    const attachments = (message.attachments ?? [])
      .map((image) =>
        image.dataUrl
          ? `<img class="user-image-attachment" src="${escapeHtml(image.dataUrl)}" alt="${escapeHtml(image.name)}" title="${escapeHtml(image.name)}" />`
          : `<span class="user-image-placeholder">▧ ${escapeHtml(image.name || "Image attachment")}</span>`,
      )
      .join("");
    return `<article class="message message--user"><div class="user-message-content">${attachments ? `<div class="user-image-attachments">${attachments}</div>` : ""}${message.text ? `<div class="user-bubble">${escapeHtml(message.text)}</div>` : ""}${message.deliveryError ? `<small class="message-delivery-error">${escapeHtml(message.deliveryError)}</small>` : ""}</div></article>`;
  }

  return `<article class="answer-card"><div class="answer-content"><small>POCKET FAMILIAR <time>${escapeHtml(message.time)}</time></small><p>${escapeHtml(message.text)}</p></div></article>`;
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
      <button class="character-card add-character" data-action="open-pet-catalog"><span class="add-character-icon">＋</span><strong>Browse pet catalog</strong></button>
      <button class="character-card add-character" data-action="add-character"><span class="add-character-icon">＋</span><strong>Create a familiar</strong></button>
    </div>
    <div class="settings-foot"><span>More character designs can be added later.</span><div class="credits-actions"><button type="button" data-action="open-artwork-credits">Credits</button><button data-action="close-settings">Done</button></div></div>
  </section></div>`;
}

function renderPetCatalogItems() {
  const addedIds = new Set(state.characters.map((character) => character.petPackageId).filter(Boolean));
  const builtInIds = new Set([
    "codex-orb--legeling",
    "raiden-shogun--lingxiaotian",
    "navia--lingxiaotian",
  ]);
  const query = petCatalogQuery.trim().toLocaleLowerCase();
  const filtered = petCatalog.filter((pet) =>
    [pet.name, pet.id, pet.author, pet.category].some((value) =>
      String(value ?? "").toLocaleLowerCase().includes(query),
    ),
  );
  const shown = filtered.slice(0, petCatalogVisibleCount);
  return `${shown.map((pet) => {
    const alreadyAdded = addedIds.has(pet.id) || builtInIds.has(pet.id);
    return `<article class="pet-catalog-card">
      <div class="pet-catalog-preview-frame"><img class="pet-catalog-preview" src="${escapeHtml(pet.previewUrl)}" loading="lazy" alt="${escapeHtml(pet.name)} pet preview" /></div>
      <div class="pet-catalog-copy"><span class="artwork-slot">${escapeHtml(pet.category)} · V${pet.spriteVersion}</span><strong>${escapeHtml(pet.name)}</strong><span>By ${escapeHtml(pet.author)}</span><span>${escapeHtml(pet.license)}</span>
        ${pet.description ? `<p>${escapeHtml(pet.description)}</p>` : ""}<a href="${escapeHtml(pet.source)}" data-open-external>Pet page ↗</a>
      </div>
      <button type="button" data-install-pet="${escapeHtml(pet.id)}" ${alreadyAdded ? "disabled" : ""}>${alreadyAdded ? "Already added" : "Install"}</button>
    </article>`;
  }).join("")}${filtered.length > shown.length ? `<button class="pet-catalog-more" type="button" data-action="show-more-pets">Show more pets (${filtered.length - shown.length} left)</button>` : ""}${filtered.length === 0 ? `<p class="pet-import-empty">No pets match that search.</p>` : ""}`;
}

function renderPetCatalogDialog() {
  return `<div class="modal-scrim pet-import-scrim" data-action="close-pet-import">
    <section class="settings-modal pet-import-dialog" role="dialog" aria-modal="true" aria-labelledby="pet-catalog-title" data-modal>
      <button class="modal-close" data-action="close-pet-import" aria-label="Close pet catalog">×</button>
      <div class="modal-eyebrow">AWESOME CODEX PET</div>
      <h2 id="pet-catalog-title">Browse pet designs</h2>
      <p class="settings-intro">Preview the artwork, then install it straight into Pocket Familiar. Codex does not need a separate install.</p>
      <label class="pet-catalog-search-label" for="pet-catalog-search">Search pets</label>
      <input class="pet-catalog-search" id="pet-catalog-search" type="search" autocomplete="off" placeholder="Name, artist, or category" value="${escapeHtml(petCatalogQuery)}" />
      ${petCatalogMessage ? `<p class="pet-import-message" role="status">${escapeHtml(petCatalogMessage)}</p>` : ""}
      <div class="pet-catalog-items">${petCatalog.length ? renderPetCatalogItems() : `<p class="pet-import-empty">Connect to Awesome Codex Pet to browse its catalog.</p>`}</div>
      <div class="settings-foot"><span>Previews load from the pet site; selected artwork is verified and saved to this app.</span><div class="credits-actions"><button type="button" data-action="refresh-pet-catalog">Refresh</button><button type="button" data-action="close-pet-import">Done</button></div></div>
    </section>
  </div>`;
}

function renderArtworkCredits() {
  const artworks = [
    {
      slot: "Base",
      name: "Codex orb",
      spriteId: "codex",
      creator: "legeling",
      license: "Non-commercial use only",
      source: "https://codexpet.top/pets/codex-orb--legeling",
      description: "Dark orb with silver eyes and a thin rainbow rim.",
    },
    {
      slot: "Ei",
      name: "Raiden Shogun",
      spriteId: "raiden",
      creator: "legeling",
      license: "CC BY-NC 4.0",
      source: "https://codexpet.top/pets/raiden-shogun--lingxiaotian",
      description: "Raiden Shogun fan-art Codex pet.",
    },
    {
      slot: "Navia",
      name: "Navia",
      spriteId: "navia",
      creator: "legeling",
      license: "CC BY-NC 4.0",
      source: "https://codexpet.top/pets/navia--lingxiaotian",
      description: "Navia fan-art Codex pet.",
    },
  ];
  for (const pet of state.characters.filter((character) => character.spriteId === "imported")) {
    artworks.push({
      slot: "Imported pet",
      name: pet.name,
      spriteId: "imported",
      asset: pet.asset,
      spriteRows: pet.spriteRows,
      creator: pet.creator ?? "Unknown creator",
      authorUrl: pet.authorUrl,
      license: pet.license ?? "See source page",
      source: pet.source,
      description: pet.description || "Installed from the Codex pet library.",
    });
  }
  return `<div class="modal-scrim" data-action="close-artwork-credits">
    <section class="settings-modal credits-dialog" role="dialog" aria-modal="true" aria-labelledby="artwork-credits-title" data-modal>
      <button class="modal-close" data-action="close-artwork-credits" aria-label="Close artwork credits">×</button>
      <div class="modal-eyebrow">COMMUNITY ARTWORK</div>
      <h2 id="artwork-credits-title">Installed pets and credits</h2>
      <p class="settings-intro">Installed pet artwork used in Pocket Familiar, with source and license details.</p>
      <div class="artwork-credit-grid">
        ${artworks.map((artwork) => `<article class="artwork-credit-card">
          <div class="artwork-preview-frame">${artwork.spriteId === "imported" ? renderCharacter(artwork, "credits-pet-sprite") : `<span class="familiar-art familiar-sprite familiar-sprite--${escapeHtml(artwork.spriteId)} credits-pet-sprite" role="img" aria-label="${escapeHtml(artwork.name)} animated preview"></span>`}</div>
          <div class="artwork-credit-copy"><span class="artwork-slot">${escapeHtml(artwork.slot)}</span><h3>${escapeHtml(artwork.name)}</h3>
            <p>${escapeHtml(artwork.description)}</p>
            <p>Artwork by ${escapeHtml(artwork.creator)} · ${escapeHtml(artwork.license)}</p>
            <a href="${escapeHtml(artwork.source)}" data-open-external>Source and license ↗</a>${artwork.authorUrl ? ` · <a href="${escapeHtml(artwork.authorUrl)}" data-open-external>Artist ↗</a>` : ""}
          </div>
        </article>`).join("")}
      </div>
      <div class="settings-foot"><span>Artwork by legeling · Awesome Codex Pet.</span><button data-action="close-artwork-credits">Done</button></div>
    </section>
  </div>`;
}

function renderCharacterDialog() {
  return `<div class="modal-scrim" data-action="close-character-dialog">
    <section class="settings-modal character-idea-dialog" role="dialog" aria-modal="true" aria-labelledby="character-idea-title" data-modal>
      <button class="modal-close" data-action="close-character-dialog" aria-label="Close">×</button>
      <div class="modal-eyebrow">NEW FAMILIAR</div>
      <h2 id="character-idea-title">Start with a pet idea</h2>
      <p class="settings-intro">Give your familiar a name or a short idea. You can personalize its look later.</p>
      <div class="character-idea-preview" aria-label="Default familiar preview">
        ${renderCharacter(characterPresets[0], "character-idea-icon")}
        <div><strong>Codex pet</strong><span>Black · default Codex scheme</span></div>
      </div>
      <form id="new-character-form">
        <label class="project-name-label" for="character-idea">Pet idea or name</label>
        <input id="character-idea" name="name" type="text" maxlength="60" autocomplete="off" placeholder="A moonlit fox" required />
        <div class="settings-foot project-dialog-actions">
          <button type="button" data-action="close-character-dialog">Cancel</button>
          <button type="submit">Add familiar</button>
        </div>
      </form>
    </section>
  </div>`;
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

function renderProjectVisibilityDialog() {
  const projects = state.projects;
  return `<div class="modal-scrim" data-action="close-project-visibility">
    <section class="settings-modal project-visibility-modal" role="dialog" aria-modal="true" aria-labelledby="project-visibility-title" data-modal>
      <button class="modal-close" data-action="close-project-visibility" aria-label="Close">×</button>
      <div class="modal-eyebrow">SIDEBAR</div>
      <h2 id="project-visibility-title">Choose visible projects</h2>
      <p class="settings-intro">Hidden projects keep their chats and history. You can show them again here.</p>
      <div class="project-visibility-list" role="group" aria-label="Visible projects">
        ${
          projects.length
            ? projects
                .map(
                  (project) => `<label class="project-visibility-row">
          <input type="checkbox" data-project-visible="${escapeHtml(project.id)}" ${project.visible !== false ? "checked" : ""} />
          <span class="project-visibility-name">${escapeHtml(project.name)}</span>
          <span class="project-visibility-count">${(project.chats ?? []).length} ${(project.chats ?? []).length === 1 ? "chat" : "chats"}</span>
        </label>`,
                )
                .join("")
            : `<p class="project-visibility-empty">No projects yet.</p>`
        }
      </div>
      <div class="project-visibility-footer"><span>Changes are saved automatically.</span><button data-action="close-project-visibility">Done</button></div>
    </section>
  </div>`;
}

function clockTime() {
  return new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" }).format(
    new Date(),
  );
}

async function addImageFiles(files) {
  let totalBytes = pendingImageAttachments.reduce(
    (total, image) => total + image.file.size,
    0,
  );
  let notice = "";
  for (const file of files) {
    if (pendingImageAttachments.length >= MAX_IMAGE_ATTACHMENTS) {
      notice = `Attach up to ${MAX_IMAGE_ATTACHMENTS} images per message.`;
      break;
    }
    if (!IMAGE_MIME_TYPES.has(file.type)) {
      notice = "Use PNG, JPEG, WebP, or GIF images.";
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES || totalBytes + file.size > MAX_TOTAL_IMAGE_BYTES) {
      notice = "Keep each image under 8 MB and all images under 20 MB.";
      continue;
    }
    let dataUrl;
    try {
      dataUrl = await readImageAsDataUrl(file);
    } catch (error) {
      notice = error.message || "Could not read the attached image.";
      continue;
    }
    totalBytes += file.size;
    pendingImageAttachments.push({
      id: `image-${crypto.randomUUID()}`,
      file,
      name: file.name || "Pasted image",
      mimeType: file.type,
      dataUrl,
    });
  }
  if (notice) connectionNotice = notice;
  render();
  document.querySelector('#composer [name="prompt"]')?.focus();
}

function readImageAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error(`Could not read ${file.name || "the attached image"}.`));
    reader.onerror = () =>
      reject(new Error(`Could not read ${file.name || "the attached image"}.`));
    reader.readAsDataURL(file);
  });
}

function clearPendingImageAttachments() {
  pendingImageAttachments = [];
}

function updateState(nextState) {
  state = nextState;
  persistState(state);
  render();
}

function finishCollapsedPetDrag(event) {
  if (!collapsedPetDrag || event.pointerId !== collapsedPetDrag.pointerId) return;
  const drag = collapsedPetDrag;
  collapsedPetDrag = null;
  void drag.startPromise
    .then(async (started) => {
      if (started && drag.moved) {
        await window.companion.updateWindowDrag({ x: drag.lastX, y: drag.lastY });
      }
    })
    .catch(() => {})
    .finally(() => window.companion.endWindowDrag())
    .catch(() => {});
  if (!drag.moved && event.type === "pointerup") void setExpanded(true);
}

app.addEventListener("pointerdown", (event) => {
  const pet = event.target.closest(".collapsed-pet");
  if (!pet || event.button !== 0) return;
  collapsedPetDrag = {
    pointerId: event.pointerId,
    startX: event.screenX,
    startY: event.screenY,
    lastX: event.screenX,
    lastY: event.screenY,
    moved: false,
  };
  try {
    pet.setPointerCapture(event.pointerId);
  } catch {
    // Dragging still works if pointer capture is unavailable.
  }
  collapsedPetDrag.startPromise = window.companion.beginWindowDrag({
    x: event.screenX,
    y: event.screenY,
  });
});

app.addEventListener("pointermove", (event) => {
  const drag = collapsedPetDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const deltaX = event.screenX - drag.startX;
  const deltaY = event.screenY - drag.startY;
  drag.lastX = event.screenX;
  drag.lastY = event.screenY;
  if (!drag.moved && Math.hypot(deltaX, deltaY) < 4) return;
  drag.moved = true;
  void drag.startPromise.then((started) => {
    if (started) {
      return window.companion.updateWindowDrag({ x: drag.lastX, y: drag.lastY });
    }
  });
});

app.addEventListener("pointerup", finishCollapsedPetDrag);
app.addEventListener("pointercancel", finishCollapsedPetDrag);

app.addEventListener(
  "pointerdown",
  (event) => {
    const collapseButton = event.target.closest('[data-action="collapse"]');
    if (!collapseButton || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    void setExpanded(false);
  },
  true,
);

async function setExpanded(expanded) {
  updateState({ ...state, expanded });
  await window.companion.setExpanded(expanded);
}

document.addEventListener("pointerdown", (event) => {
  if (!composerMenuOpen || event.target.closest(".composer-add-wrap")) return;
  composerMenuOpen = false;
  document.querySelector(".composer-menu")?.remove();
  document
    .querySelector('[data-action="toggle-composer-menu"]')
    ?.setAttribute("aria-expanded", "false");
});

app.addEventListener("click", async (event) => {
  const externalLinkTarget = event.target.closest("[data-open-external]");
  if (externalLinkTarget) {
    event.preventDefault();
    await window.companion.openExternal(externalLinkTarget.href);
    return;
  }
  const actionTarget = event.target.closest("[data-action]");
  const removeImageTarget = event.target.closest("[data-remove-image]");
  const chatTarget = event.target.closest("[data-chat]");
  const projectTarget = event.target.closest("[data-project-toggle]");
  const projectFolderTarget = event.target.closest("[data-project-folder]");
  const newChatTarget = event.target.closest("[data-project-new-chat]");
  const newChatAfterErrorTarget = event.target.closest("[data-new-chat-after-error]");
  const characterTarget = event.target.closest("[data-character]");
  const installPetTarget = event.target.closest("[data-install-pet]");
  const approvalTarget = event.target.closest("[data-approval]");

  if (removeImageTarget) {
    const image = pendingImageAttachments.find(
      (item) => item.id === removeImageTarget.dataset.removeImage,
    );
    pendingImageAttachments = pendingImageAttachments.filter(
      (item) => item.id !== removeImageTarget.dataset.removeImage,
    );
    render();
    document.querySelector('#composer [name="prompt"]')?.focus();
    return;
  }

  if (actionTarget?.dataset.action === "expand" && event.detail > 0) {
    event.preventDefault();
    return;
  }
  if (actionTarget?.dataset.action === "collapse" && event.detail > 0) return;

  if (projectFolderTarget) {
    await chooseProjectFolder(projectFolderTarget.dataset.projectFolder);
    return;
  }
  if (newChatTarget) {
    const project = state.projects.find(
      (item) => item.id === newChatTarget.dataset.projectNewChat,
    );
    if (project) updateState(addChat(state, project.id));
    return;
  }
  if (newChatAfterErrorTarget) {
    const project = state.projects.find(
      (item) => item.id === newChatAfterErrorTarget.dataset.newChatAfterError,
    );
    if (project) {
      connectionNotice = "";
      connectionActionProjectId = null;
      updateState(addChat(state, project.id));
    }
    return;
  }
  if (approvalTarget && pendingApproval) {
    const requestId = pendingApproval.requestId;
    await window.companion.resolveCodexApproval({
      requestId,
      decision: approvalTarget.dataset.approval,
    });
    pendingApproval = null;
    render();
    return;
  }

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
  if (installPetTarget) {
    petCatalogMessage = "Downloading and verifying the selected pet…";
    render();
    const result = await window.companion.installPet(installPetTarget.dataset.installPet);
    if (result?.error) {
      petCatalogMessage = result.error;
      render();
      return;
    }
    if (result?.id && !state.characters.some((character) => character.petPackageId === result.id)) {
      const nextCharacter = {
        id: `imported-${result.id}`,
        petPackageId: result.id,
        name: result.name,
        icon: "⌘",
        color: "codex-black",
        spriteId: "imported",
        spriteRows: result.spriteRows,
        asset: result.asset,
        creator: result.creator,
        authorUrl: result.authorUrl,
        source: result.source,
        license: result.license,
        category: result.category,
        description: result.description,
      };
      petCatalogOpen = false;
      petCatalogMessage = "";
      updateState({
        ...state,
        characters: [...state.characters, nextCharacter],
        activeCharacterId: nextCharacter.id,
        settingsOpen: true,
      });
    }
    return;
  }
  if (!actionTarget) return;

  const action = actionTarget.dataset.action;
  if (action === "expand") await setExpanded(true);
  if (action === "collapse") await setExpanded(false);
  if (action === "toggle-composer-menu") {
    composerMenuOpen = !composerMenuOpen;
    render();
    document.querySelector('[data-action="toggle-composer-menu"]')?.focus();
    return;
  }
  if (action === "attach-image") {
    composerMenuOpen = false;
    render();
    document.querySelector("#image-input")?.click();
    return;
  }
  if (action === "project-files") {
    const projectId = actionTarget.dataset.projectFiles;
    const selectedProject = state.projects.find((item) => item.id === projectId);
    composerMenuOpen = false;
    render();
    if (selectedProject?.cwd) {
      const error = await window.companion.openProjectFolder(selectedProject.cwd);
      if (error) {
        connectionNotice = `Could not open the project folder: ${error}`;
        render();
      }
    } else if (selectedProject) {
      await chooseProjectFolder(selectedProject.id);
    }
  }
  if (action === "maximize") await window.companion.toggleMaximize();
  if (action === "quit") await window.companion.quit();
  if (action === "settings") updateState({ ...state, settingsOpen: true });
  if (action === "open-pet-catalog" || action === "refresh-pet-catalog") {
    petCatalogOpen = true;
    petCatalogMessage = "Loading the pet catalog…";
    render();
    const response = await window.companion.listPetCatalog();
    petCatalog = response?.pets ?? [];
    petCatalogMessage = response?.error ?? "";
    petCatalogQuery = "";
    petCatalogVisibleCount = 36;
    render();
    return;
  }
  if (action === "close-pet-import") {
    if (event.target.closest("[data-modal]") && !event.target.closest("button")) return;
    petCatalogOpen = false;
    petCatalogMessage = "";
    render();
    return;
  }
  if (action === "show-more-pets") {
    petCatalogVisibleCount += 36;
    render();
    document.querySelector("[data-action='show-more-pets']")?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (action === "open-artwork-credits") {
    creditsOpen = true;
    render();
    return;
  }
  if (action === "close-artwork-credits") {
    if (event.target.closest("[data-modal]") && !event.target.closest("button")) return;
    creditsOpen = false;
    render();
    return;
  }
  if (action === "add-project") {
    updateState({ ...state, projectDialogOpen: true });
  }
  if (action === "open-project-visibility") {
    updateState({ ...state, projectVisibilityOpen: true });
  }
  if (action === "close-project-visibility") {
    const closeControlModal = event.target
      .closest('[data-action="close-project-visibility"]')
      ?.closest("[data-modal]");
    if (event.target.closest("[data-modal]") && !closeControlModal) return;
    updateState({ ...state, projectVisibilityOpen: false });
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
  if (action === "close-character-dialog") {
    const clickedCloseButton = event.target.closest(
      'button[data-action="close-character-dialog"]',
    );
    if (event.target.closest("[data-modal]") && !clickedCloseButton) return;
    characterDialogOpen = false;
    render();
  }
  if (action === "add-character") {
    characterDialogOpen = true;
    render();
    document.querySelector("#character-idea")?.focus();
  }
});

app.addEventListener("input", (event) => {
  const search = event.target.closest("#pet-catalog-search");
  if (!search) return;
  petCatalogQuery = search.value;
  petCatalogVisibleCount = 36;
  const items = document.querySelector(".pet-catalog-items");
  if (items) items.innerHTML = renderPetCatalogItems();
});

app.addEventListener("change", (event) => {
  const imageInput = event.target.closest("#image-input");
  if (imageInput) {
    const files = [...(imageInput.files ?? [])];
    imageInput.value = "";
    if (files.length) void addImageFiles(files);
    return;
  }
  const visibilityInput = event.target.closest("[data-project-visible]");
  if (!visibilityInput) return;
  const projectId = visibilityInput.dataset.projectVisible;
  updateState({
    ...state,
    projects: state.projects.map((project) =>
      project.id === projectId
        ? { ...project, visible: visibilityInput.checked }
        : project,
    ),
  });
  [...document.querySelectorAll("[data-project-visible]")]
    .find((input) => input.dataset.projectVisible === projectId)
    ?.focus();
});

app.addEventListener("paste", (event) => {
  if (!event.target.closest('#composer [name="prompt"]')) return;
  const imageFiles = [...(event.clipboardData?.items ?? [])]
    .filter((item) => item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (!imageFiles.length) return;
  event.preventDefault();
  void addImageFiles(imageFiles);
});

app.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && creditsOpen) {
    creditsOpen = false;
    render();
    document.querySelector('[data-action="open-artwork-credits"]')?.focus();
    return;
  }
  if (event.key === "Escape" && composerMenuOpen) {
    composerMenuOpen = false;
    render();
    document.querySelector('[data-action="toggle-composer-menu"]')?.focus();
    return;
  }
  const prompt = event.target.closest('#composer [name="prompt"]');
  if (
    !prompt ||
    event.key !== "Enter" ||
    event.shiftKey ||
    event.isComposing ||
    event.keyCode === 229
  ) {
    return;
  }
  event.preventDefault();
  prompt.form?.requestSubmit();
});

app.addEventListener("submit", async (event) => {
  if (event.target.id === "new-project-form") {
    event.preventDefault();
    const name = event.target.elements.name.value;
    updateState({ ...addProject(state, name), projectDialogOpen: false });
    return;
  }
  if (event.target.id === "new-character-form") {
    event.preventDefault();
    const name = event.target.elements.name.value;
    const nextState = addCharacter(state, name);
    if (nextState !== state) {
      characterDialogOpen = false;
      updateState({ ...nextState, settingsOpen: true });
    }
    return;
  }
  if (event.target.id !== "composer") return;
  event.preventDefault();
  const input = event.target.elements.prompt;
  const text = input.value.trim();
  const chat = activeChat(state);
  if (!chat || (!text && !pendingImageAttachments.length)) return;

  let imageInputs;
  try {
    imageInputs = await Promise.all(
      pendingImageAttachments.map((image) => ({
        name: image.name,
        mimeType: image.mimeType,
        dataUrl: image.dataUrl,
      })),
    );
  } catch (error) {
    connectionNotice = error.message || "Could not read the attached image.";
    render();
    return;
  }

  const chatId = chat.id;
  let project = state.projects.find((item) =>
    item.chats?.some((entry) => entry.id === chatId),
  );
  if (!project) return;
  if (!project.cwd) {
    const cwd = await window.companion.chooseProjectFolder();
    if (!cwd) return;
    project = { ...project, cwd };
    state = {
      ...state,
      projects: state.projects.map((item) => (item.id === project.id ? project : item)),
    };
  }

  let sentState = chat.threadId ? state : clearChatMessages(state, chatId);
  if (chat.title === "New chat") {
    const title = text || `Image: ${imageInputs[0]?.name ?? "attachment"}`;
    sentState = setChatTitle(sentState, chatId, title.slice(0, 48));
  }
  const userMessageId = `user-${Date.now()}`;
  sentState = addMessage(sentState, chatId, {
    id: userMessageId,
    role: "user",
    kind: "text",
    text,
    attachments: imageInputs.map(({ name, mimeType, dataUrl }) => ({
      name,
      mimeType,
      dataUrl,
    })),
    time: clockTime(),
  });
  updateState(sentState);
  connectionNotice = "Connecting to Codex…";
  render();
  try {
    const result = await window.companion.sendCodexMessage({
      cwd: chat.cwd ?? project.cwd,
      text,
      threadId: chat.threadId,
      chatId,
      images: imageInputs,
    });
    if (result.error) throw new Error(result.error);
    updateState(setChatThreadId(state, chatId, result.threadId, chat.cwd ?? project.cwd));
    connectionNotice = "";
    clearPendingImageAttachments();
  } catch (error) {
    const isActiveWriter = /already has an active writer/i.test(error.message ?? "");
    if (isActiveWriter) {
      const reason = "Not sent: this thread is open in another Codex session.";
      connectionNotice =
        "This message was not sent because Codex Desktop owns this thread.";
      connectionActionProjectId = project.id;
      let failedState = markMessageNotSent(state, chatId, userMessageId, reason);
      failedState = setChatStatus(failedState, chatId, chat.status ?? "ready");
      updateState(failedState);
    } else {
      connectionNotice = error.message || "Could not connect to Codex.";
      connectionActionProjectId = null;
      updateState(setChatStatus(state, chatId, "needs-input"));
    }
  }
  render();
});

window.companion.onCollapsed(() => updateState({ ...state, expanded: false }));

async function chooseProjectFolder(projectId) {
  const cwd = await window.companion.chooseProjectFolder();
  if (!cwd) return;
  connectionNotice = "";
  updateState({
    ...state,
    projects: state.projects.map((project) =>
      project.id === projectId ? { ...project, cwd } : project,
    ),
  });
  await syncCodexThreads();
}

window.companion.onCodexEvent((message) => {
  const params = message?.params ?? {};
  const threadId = params.threadId ?? params.turn?.threadId;
  const chat =
    (threadId
      ? state.projects
          .flatMap((project) => project.chats ?? [])
          .find((item) => item.threadId === threadId)
      : null) ??
    state.projects
      .flatMap((project) => project.chats ?? [])
      .find((item) => item.id === message.companionChatId);

  if (message.method === "companion/approval") {
    pendingApproval = params;
    const approvalChat =
      chat ??
      state.projects
        .flatMap((project) => project.chats ?? [])
        .find((item) => item.id === message.companionChatId);
    if (approvalChat) {
      if (params.threadId && approvalChat.threadId !== params.threadId) {
        state = setChatThreadId(state, approvalChat.id, params.threadId);
      }
      updateState(setChatStatus(state, approvalChat.id, "needs-input"));
    }
    render();
    return;
  }
  if (message.method === "companion/disconnected") {
    connectionNotice = params.message ?? "Codex disconnected.";
    const runningChats = state.projects
      .flatMap((project) => project.chats ?? [])
      .filter((item) => item.threadId && item.status === "running");
    let nextState = state;
    for (const runningChat of runningChats) {
      nextState = setChatStatus(nextState, runningChat.id, "ready");
    }
    if (nextState !== state) updateState(nextState);
    render();
    return;
  }
  if (!chat) return;

  if (threadId && chat.threadId !== threadId) {
    state = setChatThreadId(state, chat.id, threadId);
    persistState(state);
  }

  if (message.method === "turn/started") {
    updateState(setChatStatus(state, chat.id, "running"));
    return;
  }
  if (message.method === "thread/status/changed") {
    const status = params.status ?? {};
    const needsInput = status.activeFlags?.some((flag) =>
      ["waitingOnApproval", "waitingOnInput", "waitingOnUserInput"].includes(flag),
    );
    const mappedStatus =
      status.type === "active"
        ? needsInput
          ? "needs-input"
          : "running"
        : status.type === "systemError"
          ? "needs-input"
          : "ready";
    updateState(setChatStatus(state, chat.id, mappedStatus));
    return;
  }
  if (message.method === "item/agentMessage/delta") {
    updateState(appendMessageDelta(state, chat.id, params.itemId, params.delta ?? ""));
    return;
  }
  if (message.method === "item/completed" && params.item?.type === "agentMessage") {
    updateState(replaceMessage(state, chat.id, params.item.id, params.item));
    return;
  }
  if (message.method === "turn/completed") {
    const status = params.turn?.status === "failed" ? "needs-input" : "ready";
    let nextState = setChatStatus(state, chat.id, status);
    const errorText = params.turn?.error?.message;
    if (errorText) {
      nextState = addMessage(nextState, chat.id, {
        id: `error-${params.turn.id ?? Date.now()}`,
        role: "assistant",
        kind: "text",
        text: errorText,
        time: clockTime(),
      });
    }
    updateState(nextState);
    return;
  }
  if (message.method === "serverRequest/resolved") {
    updateState(setChatStatus(state, chat.id, "running"));
    pendingApproval = null;
    render();
  }
});

function mapThreadStatus(status = {}) {
  if (status.type === "active") {
    return status.activeFlags?.some((flag) =>
      ["waitingOnApproval", "waitingOnInput", "waitingOnUserInput"].includes(flag),
    )
      ? "needs-input"
      : "running";
  }
  return status.type === "systemError" ? "needs-input" : "ready";
}

async function syncCodexThreads() {
  let workspaceRoot;
  try {
    workspaceRoot = await window.companion.getWorkspaceRoot();
  } catch (error) {
    connectionNotice = error.message || "Could not locate this project folder.";
    isSyncingCodex = false;
    render();
    return;
  }
  let workspaceProject = workspaceRoot
    ? (state.projects.find((project) => samePath(project.cwd, workspaceRoot)) ??
      state.projects.find(
        (project) => project.name.toLocaleLowerCase() === "pocket familiar",
      ))
    : null;
  let nextState = state;
  if (workspaceRoot) {
    if (!workspaceProject) {
      workspaceProject = {
        id: "workspace-pocket-familiar",
        name: "Pocket Familiar",
        cwd: workspaceRoot,
        expanded: true,
        chats: [],
      };
      nextState = { ...nextState, projects: [...nextState.projects, workspaceProject] };
    } else {
      workspaceProject = {
        ...workspaceProject,
        name: "Pocket Familiar",
        cwd: workspaceRoot,
      };
      nextState = {
        ...nextState,
        projects: nextState.projects.map((project) =>
          project.id === workspaceProject.id ? workspaceProject : project,
        ),
      };
    }
  }
  const localProjectOverrides = new Map([
    // Codex desktop files this chat under the repository; app-server still reports its old folder.
    ["01a23d1d-a0ea-7582-9f5f-5426a3d1fe8d", workspaceProject?.id],
  ]);
  const savedThreads = state.projects.flatMap((project) =>
    (project.chats ?? [])
      .filter((chat) => chat.threadId)
      .map((chat) => ({ chatId: chat.id, threadId: chat.threadId })),
  );
  const projectScopes = new Map();
  for (const project of state.projects) {
    for (const cwd of [project.cwd, ...(project.chats ?? []).map((chat) => chat.cwd)]) {
      if (cwd) {
        projectScopes.set(`${project.id}\n${cwd}`, {
          id: project.id,
          name: project.name,
          cwd,
        });
      }
    }
  }
  if (workspaceProject) {
    projectScopes.set(`${workspaceProject.id}\\n${workspaceRoot}`, {
      id: workspaceProject.id,
      name: workspaceProject.name,
      cwd: workspaceRoot,
    });
  }
  try {
    const resumed = savedThreads.length
      ? await window.companion.resumeCodexThreads(savedThreads)
      : [];
    const discovered = await window.companion.discoverCodexThreads({
      projects: [...projectScopes.values()],
      includeAll: true,
    });
    const errors = [...resumed, ...discovered].filter((result) => result.error);
    for (const result of resumed) {
      if (!result.threadId) continue;
      const chat = nextState.projects
        .flatMap((project) => project.chats ?? [])
        .find((item) => item.threadId === result.threadId);
      if (chat)
        nextState = setChatStatus(nextState, chat.id, mapThreadStatus(result.status));
    }
    for (const thread of discovered) {
      if (!thread.threadId) continue;
      const targetProjectId =
        localProjectOverrides.get(thread.threadId) ?? thread.projectId;
      const existingChat = nextState.projects
        .flatMap((project) => project.chats ?? [])
        .find((item) => item.threadId === thread.threadId);
      if (existingChat) {
        if (
          targetProjectId &&
          nextState.projects.some((project) => project.id === targetProjectId) &&
          nextState.projects.find((project) =>
            project.chats?.some((chat) => chat.id === existingChat.id),
          )?.id !== targetProjectId
        ) {
          nextState = moveChatToProject(nextState, existingChat.id, targetProjectId);
        }
        nextState = setChatStatus(
          nextState,
          existingChat.id,
          mapThreadStatus(thread.status),
        );
        if (!existingChat.messages?.length && thread.messages?.length) {
          nextState = replaceChatMessages(nextState, existingChat.id, thread.messages);
        }
        continue;
      }
      const importedChat = {
        id: thread.chatId,
        title: thread.title,
        preview: thread.preview,
        icon: "◇",
        status: mapThreadStatus(thread.status),
        updated: "now",
        threadId: thread.threadId,
        cwd: thread.cwd,
        messages: thread.messages ?? [],
      };
      const projectExists = nextState.projects.some(
        (project) => project.id === targetProjectId,
      );
      nextState = projectExists
        ? {
            ...nextState,
            projects: nextState.projects.map((project) =>
              project.id === targetProjectId
                ? { ...project, chats: [...(project.chats ?? []), importedChat] }
                : project,
            ),
          }
        : {
            ...nextState,
            projects: [
              ...nextState.projects,
              {
                id: targetProjectId,
                name:
                  targetProjectId === workspaceProject?.id
                    ? workspaceProject.name
                    : thread.projectName,
                cwd: thread.cwd,
                expanded: true,
                chats: [importedChat],
              },
            ],
          };
      if (!nextState.activeChatId) nextState.activeChatId = importedChat.id;
    }
    const activeWriterError = resumed.find(
      (result) => result.error && /already has an active writer/i.test(result.error),
    );
    isSyncingCodex = false;
    // Codex requests await the server; merge into live UI state, not the stale pre-sync snapshot.
    const latestState = state;
    const latestProjectsById = new Map(
      latestState.projects.map((project) => [project.id, project]),
    );
    const syncedProjectIds = new Set(nextState.projects.map((project) => project.id));
    const syncedChatIds = new Set(
      nextState.projects.flatMap((project) =>
        (project.chats ?? []).map((chat) => chat.id),
      ),
    );
    const mergedProjects = nextState.projects.map((syncedProject) => {
      const latestProject = latestProjectsById.get(syncedProject.id);
      if (!latestProject) return syncedProject;

      const latestChatsById = new Map(
        (latestProject.chats ?? []).map((chat) => [chat.id, chat]),
      );
      const mergedChatIds = new Set();
      const mergedChats = (syncedProject.chats ?? []).map((syncedChat) => {
        mergedChatIds.add(syncedChat.id);
        const latestChat = latestChatsById.get(syncedChat.id);
        if (!latestChat) return syncedChat;
        return {
          ...syncedChat,
          ...latestChat,
          messages: latestChat.messages?.length
            ? latestChat.messages
            : syncedChat.messages,
        };
      });
      mergedChats.push(
        ...(latestProject.chats ?? []).filter(
          (chat) => !mergedChatIds.has(chat.id) && !syncedChatIds.has(chat.id),
        ),
      );

      return {
        ...syncedProject,
        expanded: latestProject.expanded,
        visible: latestProject.visible,
        cwd: latestProject.cwd ?? syncedProject.cwd,
        chats: mergedChats,
      };
    });
    mergedProjects.push(
      ...latestState.projects.filter((project) => !syncedProjectIds.has(project.id)),
    );
    const mergedChatIds = new Set(
      mergedProjects.flatMap((project) => (project.chats ?? []).map((chat) => chat.id)),
    );
    nextState = {
      ...nextState,
      activeChatId: mergedChatIds.has(latestState.activeChatId)
        ? latestState.activeChatId
        : nextState.activeChatId,
      expanded: latestState.expanded,
      settingsOpen: latestState.settingsOpen,
      projectDialogOpen: latestState.projectDialogOpen,
      projectVisibilityOpen: latestState.projectVisibilityOpen,
      projects: mergedProjects,
    };
    if (activeWriterError) {
      const blockedChat = nextState.projects
        .flatMap((project) => project.chats ?? [])
        .find((chat) => chat.threadId === activeWriterError.threadId);
      const blockedProject = nextState.projects.find((project) =>
        project.chats?.some((chat) => chat.id === blockedChat?.id),
      );
      const importedThread = discovered.find(
        (thread) => thread.threadId === activeWriterError.threadId,
      );
      const lastLocalUserMessage = [...(blockedChat?.messages ?? [])]
        .reverse()
        .find((message) => message.role === "user" && /^user-\d+$/.test(message.id));
      const messageIsInCodexHistory = importedThread?.messages?.some(
        (message) =>
          message.role === "user" && message.text === lastLocalUserMessage?.text,
      );
      if (
        blockedChat &&
        lastLocalUserMessage &&
        Array.isArray(importedThread?.messages) &&
        !messageIsInCodexHistory
      ) {
        nextState = markMessageNotSent(
          nextState,
          blockedChat.id,
          lastLocalUserMessage.id,
          "Not sent: this thread is open in another Codex session.",
        );
      }
      if (blockedChat) {
        nextState = setChatStatus(
          nextState,
          blockedChat.id,
          mapThreadStatus(importedThread?.status),
        );
      }
      connectionNotice = blockedProject
        ? "This thread is open in Codex Desktop. Start a separate companion chat to continue here."
        : "A Codex thread is open in another session and can’t be continued here.";
      connectionActionProjectId = blockedProject?.id ?? null;
    } else {
      connectionNotice = errors[0]?.error ?? "";
      connectionActionProjectId = null;
    }
    updateState(nextState);
  } catch (error) {
    connectionNotice = error.message || "Could not connect to Codex.";
    isSyncingCodex = false;
    render();
  }
}

function samePath(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const normalize = (value) =>
    value.replace(/\\/g, "/").replace(/\/+$/, "").toLocaleLowerCase();
  return normalize(left) === normalize(right);
}

syncCodexThreads();

render();
