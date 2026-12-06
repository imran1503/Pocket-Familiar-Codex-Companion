export const characterPresets = [
  {
    id: "ei",
    name: "Raiden Ei",
    icon: "✦",
    color: "violet",
    asset: "assets/raiden-ei-familiar.png",
  },
  {
    id: "navia",
    name: "Navia",
    icon: "✿",
    color: "gold",
    asset: "assets/navia-familiar.png",
  },
];

export function createInitialState() {
  return {
    expanded: true,
    activeChatId: "email-fix",
    activeCharacterId: "ei",
    settingsOpen: false,
    projectDialogOpen: false,
    characters: [...characterPresets],
    projects: [
      {
        id: "pocket-familiar",
        name: "Pocket Familiar Codex Companion",
        expanded: true,
        chats: [
          {
            id: "email-fix",
            title: "Email fix",
            icon: "✉",
            status: "needs-input",
            updated: "now",
            messages: [
              {
                id: "request",
                role: "user",
                kind: "text",
                text: "Can you help me fix this email? It’s a bit too casual. Keep it polite, concise, and professional: “hey, can we push the meeting to friday? things are a bit tight on my end.”",
                time: "10:24",
              },
              {
                id: "reply",
                role: "assistant",
                kind: "text",
                text: "Here’s a polished, professional version of your email:\n\n“Hello,\nWould it be possible to reschedule the meeting to Friday? I’m currently working through a few time-sensitive items and would appreciate the additional time.\nThank you for your understanding.”\n\nThis keeps your request polite and professional, clearly states the reason, and remains concise.",
                time: "10:24",
              },
            ],
          },
          {
            id: "weekly-plan",
            title: "Weekly plan",
            icon: "▦",
            status: "ready",
            updated: "8m",
            messages: [
              {
                id: "weekly-1",
                role: "assistant",
                kind: "text",
                text: "Your week is grouped into focus blocks, meetings, and time to catch up.",
                time: "10:16",
              },
            ],
          },
          {
            id: "research",
            title: "Research",
            icon: "◇",
            status: "running",
            updated: "2m",
            messages: [
              {
                id: "research-1",
                role: "assistant",
                kind: "progress",
                text: "Gathering sources and summarizing the key findings",
                time: "10:22",
              },
            ],
          },
        ],
      },
      { id: "dmv-project", name: "DMV Project", expanded: false, chats: [] },
      { id: "linkedin", name: "LinkedIn", expanded: false, chats: [] },
    ],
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
  if (chats.some((chat) => chat.status === "needs-input")) return "needs-input";
  if (chats.some((chat) => chat.status === "running")) return "running";
  return "ready";
}

export function addCharacter(state, name, id = `custom-${Date.now()}`) {
  const cleanName = name.trim();
  if (!cleanName) return state;

  const character = {
    id,
    name: cleanName,
    icon: cleanName.slice(0, 1).toUpperCase(),
    color: "mint",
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
