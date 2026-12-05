export const characterPresets = [
  { id: "ei", name: "Raiden Ei", icon: "✦", color: "violet" },
  { id: "navia", name: "Navia", icon: "✿", color: "gold" },
];

export function createInitialState() {
  return {
    expanded: true,
    activeChatId: "settings-polish",
    activeCharacterId: "ei",
    settingsOpen: false,
    characters: [...characterPresets],
    chats: [
      {
        id: "settings-polish",
        title: "Polish the settings screen",
        status: "working",
        updated: "now",
        messages: [
          {
            id: "welcome",
            role: "assistant",
            kind: "text",
            text: "I’m reviewing the settings screen now. I’ll check the layout, labels, and keyboard flow, then suggest a focused set of changes.",
            time: "10:42",
          },
          {
            id: "progress-1",
            role: "assistant",
            kind: "progress",
            text: "Looking through the settings components",
            time: "10:43",
          },
        ],
      },
      {
        id: "fix-tests",
        title: "Fix the failing tests",
        status: "waiting",
        updated: "4m",
        messages: [
          {
            id: "fix-tests-1",
            role: "assistant",
            kind: "text",
            text: "I found the failing test. The expected value is out of date after the recent rename.",
            time: "10:38",
          },
        ],
      },
      {
        id: "readme",
        title: "Update the README",
        status: "done",
        updated: "Yesterday",
        messages: [
          {
            id: "readme-1",
            role: "assistant",
            kind: "text",
            text: "The install steps and screenshots are updated. I also added a short troubleshooting section.",
            time: "Yesterday",
          },
        ],
      },
    ],
  };
}

export function activeChat(state) {
  return state.chats.find((chat) => chat.id === state.activeChatId) ?? null;
}

export function unreadCount(state) {
  return state.chats.filter((chat) => chat.status === "waiting").length;
}

export function addCharacter(state, name, id = `custom-${Date.now()}`) {
  const cleanName = name.trim();
  if (!cleanName) return state;

  const character = {
    id,
    name: cleanName,
    icon: cleanName.slice(0, 1).toUpperCase(),
    color: "mint",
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
    chats: state.chats.map((chat) =>
      chat.id === chatId ? { ...chat, messages: [...chat.messages, message] } : chat,
    ),
  };
}
