export const characterPresets = [
  {
    id: "codex",
    name: "Codex",
    icon: "⌘",
    color: "codex-black",
    spriteId: "codex",
    asset: null,
  },
  {
    id: "ei",
    name: "Raiden Ei",
    icon: "✦",
    color: "violet",
    spriteId: "raiden",
    asset: null,
  },
  {
    id: "navia",
    name: "Navia",
    icon: "✿",
    color: "gold",
    spriteId: "navia",
    asset: null,
  },
];

export function createInitialState() {
  return {
    expanded: false,
    activeChatId: null,
    activeCharacterId: "codex",
    settingsOpen: false,
    projectDialogOpen: false,
    projectVisibilityOpen: false,
    characters: [...characterPresets],
    projects: [],
  };
}

export function toggleProject(state, projectId) {
  return {
    ...state,
    projects: state.projects.map((project) =>
      project.id === projectId ? { ...project, expanded: !project.expanded } : project,
    ),
  };
}

export function addProject(state, name, id = `project-${Date.now()}`) {
  const cleanName = name.trim();
  if (!cleanName) return state;

  return {
    ...state,
    projects: [...state.projects, { id, name: cleanName, expanded: true, chats: [] }],
  };
}

export function addChat(state, projectId, title = "New chat", id = `chat-${Date.now()}`) {
  const chat = {
    id,
    title,
    icon: "◇",
    status: "ready",
    updated: "now",
    messages: [],
  };
  return {
    ...state,
    activeChatId: id,
    projects: state.projects.map((project) =>
      project.id === projectId
        ? { ...project, expanded: true, chats: [...(project.chats ?? []), chat] }
        : project,
    ),
  };
}

export function allChats(state) {
  return state.projects.flatMap((project) => project.chats ?? []);
}

export function activeChat(state) {
  return allChats(state).find((chat) => chat.id === state.activeChatId) ?? null;
}

export function unreadCount(state) {
  return allChats(state).filter((chat) => chat.threadId && chat.status === "needs-input")
    .length;
}

export function familiarStatus(state) {
  const chats = allChats(state).filter((chat) => chat.threadId);
  if (chats.some((chat) => chat.status === "running")) return "running";
  if (chats.some((chat) => chat.status === "needs-input")) return "needs-input";
  return "ready";
}

export function addCharacter(state, name, id = `custom-${Date.now()}`) {
  const cleanName = name.trim();
  if (!cleanName) return state;

  const character = {
    id,
    name: cleanName,
    icon: "⌘",
    color: "codex-black",
    spriteId: "codex",
    asset: null,
  };
  return {
    ...state,
    characters: [...state.characters, character],
    activeCharacterId: character.id,
  };
}

export function addMessage(state, chatId, message) {
  return {
    ...state,
    projects: state.projects.map((project) => ({
      ...project,
      chats: (project.chats ?? []).map((chat) =>
        chat.id === chatId
          ? { ...chat, messages: [...(chat.messages ?? []), message] }
          : chat,
      ),
    })),
  };
}

export function markMessageNotSent(state, chatId, messageId, reason) {
  return updateChat(state, chatId, (chat) => ({
    ...chat,
    messages: (chat.messages ?? []).map((message) =>
      message.id === messageId ? { ...message, deliveryError: reason } : message,
    ),
  }));
}

export function setChatStatus(state, chatId, status) {
  return updateChat(state, chatId, (chat) => ({ ...chat, status }));
}

export function appendMessageDelta(state, chatId, messageId, delta) {
  return updateChat(state, chatId, (chat) => {
    const messages = [...(chat.messages ?? [])];
    const existingIndex = messages.findIndex((message) => message.id === messageId);
    if (existingIndex === -1) {
      messages.push({
        id: messageId,
        role: "assistant",
        kind: "text",
        text: delta,
        time: "",
      });
    } else {
      messages[existingIndex] = {
        ...messages[existingIndex],
        text: `${messages[existingIndex].text ?? ""}${delta}`,
      };
    }
    return { ...chat, messages };
  });
}

export function replaceMessage(state, chatId, messageId, message) {
  return updateChat(state, chatId, (chat) => {
    const messages = [...(chat.messages ?? [])];
    const existingIndex = messages.findIndex((item) => item.id === messageId);
    const replacement = {
      ...message,
      id: messageId,
      role: "assistant",
      kind: "text",
      time: message.time ?? "",
    };
    if (existingIndex === -1) messages.push(replacement);
    else messages[existingIndex] = replacement;
    return { ...chat, messages };
  });
}

export function clearChatMessages(state, chatId) {
  return updateChat(state, chatId, (chat) => ({ ...chat, messages: [] }));
}

export function replaceChatMessages(state, chatId, messages) {
  return updateChat(state, chatId, (chat) => ({ ...chat, messages }));
}

export function setChatThreadId(state, chatId, threadId, cwd) {
  return updateChat(state, chatId, (chat) => ({ ...chat, threadId, cwd }));
}

export function setChatTitle(state, chatId, title) {
  return updateChat(state, chatId, (chat) => ({ ...chat, title }));
}

export function moveChatToProject(state, chatId, projectId) {
  let movedChat = null;
  const projects = state.projects.map((project) => {
    const chats = project.chats ?? [];
    const remainingChats = chats.filter((chat) => {
      if (chat.id !== chatId) return true;
      movedChat = chat;
      return false;
    });
    return remainingChats.length === chats.length
      ? project
      : { ...project, chats: remainingChats };
  });
  if (!movedChat) return state;
  return {
    ...state,
    projects: projects.map((project) =>
      project.id === projectId
        ? { ...project, expanded: true, chats: [...(project.chats ?? []), movedChat] }
        : project,
    ),
  };
}

function updateChat(state, chatId, update) {
  return {
    ...state,
    projects: state.projects.map((project) => ({
      ...project,
      chats: (project.chats ?? []).map((chat) =>
        chat.id === chatId ? update(chat) : chat,
      ),
    })),
  };
}
