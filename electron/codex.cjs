const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const readline = require("node:readline");

class CodexAppServer {
  constructor() {
    this.process = null;
    this.reader = null;
    this.nextRequestId = 1;
    this.pending = new Map();
    this.approvals = new Map();
    this.threadChats = new Map();
    this.activeItems = new Map();
    this.pendingImageFiles = new Map();
    this.ready = null;
    this.onEvent = () => {};
  }

  async connect() {
    if (this.ready) return this.ready;

    this.ready = new Promise((resolve, reject) => {
      const child = spawn("codex", ["app-server", "--listen", "stdio://"], {
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
      });
      this.process = child;
      this.reader = readline.createInterface({ input: child.stdout });
      this.reader.on("line", (line) => this.handleLine(line));
      child.once("error", (error) => this.fail(error));
      child.once("exit", (code) => {
        this.fail(new Error(`Codex app-server exited (${code ?? "unknown status"}).`));
      });

      this.request("initialize", {
        clientInfo: {
          name: "pocket_familiar",
          title: "Pocket Familiar",
          version: "0.1.0",
        },
      })
        .then(() => {
          this.notify("initialized", {});
          resolve();
        })
        .catch(reject);
    });

    try {
      await this.ready;
    } catch (error) {
      this.ready = null;
      this.stop();
      throw error;
    }
  }

  handleLine(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }

    if (message.id !== undefined && message.method) {
      this.handleServerRequest(message);
      return;
    }

    if (message.id !== undefined) {
      const request = this.pending.get(message.id);
      if (!request) return;
      clearTimeout(request.timer);
      this.pending.delete(message.id);
      if (message.error) {
        request.reject(new Error(message.error.message ?? "Codex request failed."));
      } else {
        request.resolve(message.result ?? {});
      }
      return;
    }

    if (message.method === "serverRequest/resolved") {
      this.approvals.delete(message.params?.requestId);
    }
    if (message.method === "item/started" && message.params?.threadId) {
      const item = message.params.item;
      if (item?.id) this.activeItems.set(`${message.params.threadId}:${item.id}`, item);
    }
    if (message.method === "item/completed" && message.params?.threadId) {
      const itemId = message.params.item?.id;
      if (itemId) this.activeItems.delete(`${message.params.threadId}:${itemId}`);
    }
    const threadId = message.params?.threadId ?? message.params?.turn?.threadId;
    if (message.method === "turn/completed" && threadId) {
      void this.cleanupThreadImages(threadId);
    }
    this.onEvent({
      ...message,
      companionChatId: threadId ? this.threadChats.get(threadId) : undefined,
    });
  }

  handleServerRequest(message) {
    const approvalMethods = new Set([
      "item/commandExecution/requestApproval",
      "item/fileChange/requestApproval",
      "item/permissions/requestApproval",
    ]);
    if (!approvalMethods.has(message.method)) {
      this.write({
        id: message.id,
        error: { code: -32601, message: "Unsupported request." },
      });
      return;
    }

    const item = this.activeItems.get(
      `${message.params?.threadId}:${message.params?.itemId}`,
    );
    if (message.method === "item/fileChange/requestApproval" && !item?.changes?.length) {
      this.write({ id: message.id, result: { decision: "decline" } });
      return;
    }

    this.approvals.set(message.id, message.method);
    this.onEvent({
      method: "companion/approval",
      params: {
        requestId: message.id,
        approvalMethod: message.method,
        ...message.params,
        item,
      },
      companionChatId: this.threadChats.get(message.params?.threadId),
    });
  }

  request(method, params, timeoutMs = 30_000) {
    const id = this.nextRequestId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Codex request timed out: ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ method, id, params });
    });
  }

  notify(method, params) {
    this.write({ method, params });
  }

  write(message) {
    if (!this.process?.stdin?.writable)
      throw new Error("Codex app-server is not connected.");
    this.process.stdin.write(`${JSON.stringify(message)}\n`);
  }

  async sendMessage({ cwd, text, threadId, chatId, imagePaths = [] }) {
    await this.connect();
    if (threadId) {
      await this.request("thread/resume", { threadId, excludeTurns: true });
    } else {
      const result = await this.request("thread/start", {
        cwd,
        approvalPolicy: "on-request",
        sandbox: "workspace-write",
        serviceName: "pocket_familiar",
      });
      threadId = result.thread?.id;
      if (typeof threadId !== "string")
        throw new Error("Codex did not return a thread id.");
    }
    this.threadChats.set(threadId, chatId);

    const input = [
      ...(text ? [{ type: "text", text }] : []),
      ...imagePaths.map((imagePath) => ({ type: "localImage", path: imagePath })),
    ];
    if (imagePaths.length) {
      this.pendingImageFiles.set(threadId, [
        ...(this.pendingImageFiles.get(threadId) ?? []),
        ...imagePaths,
      ]);
    }
    try {
      await this.request("turn/start", {
        threadId,
        input,
        cwd,
        approvalPolicy: "on-request",
        sandboxPolicy: {
          type: "workspaceWrite",
          writableRoots: [cwd],
          networkAccess: false,
        },
      });
    } catch (error) {
      await this.removePendingImages(threadId, imagePaths);
      throw error;
    }
    return threadId;
  }

  async removePendingImages(threadId, imagePaths) {
    const pending = this.pendingImageFiles.get(threadId) ?? [];
    const remove = new Set(imagePaths);
    const remaining = pending.filter((imagePath) => !remove.has(imagePath));
    if (remaining.length) this.pendingImageFiles.set(threadId, remaining);
    else this.pendingImageFiles.delete(threadId);
    await Promise.all(
      imagePaths.map((imagePath) => fs.rm(imagePath, { force: true }).catch(() => {})),
    );
  }

  async cleanupThreadImages(threadId) {
    const imagePaths = this.pendingImageFiles.get(threadId) ?? [];
    this.pendingImageFiles.delete(threadId);
    await Promise.all(
      imagePaths.map((imagePath) => fs.rm(imagePath, { force: true }).catch(() => {})),
    );
  }

  async resumeThreads(threads) {
    await this.connect();
    const results = [];
    for (const entry of threads) {
      this.threadChats.set(entry.threadId, entry.chatId);
      try {
        await this.request("thread/resume", {
          threadId: entry.threadId,
          excludeTurns: true,
        });
        const result = await this.request("thread/read", { threadId: entry.threadId });
        results.push({
          threadId: entry.threadId,
          status: result.thread?.status ?? { type: "idle" },
        });
      } catch (error) {
        results.push({ threadId: entry.threadId, error: error.message });
      }
    }
    return results;
  }

  async loadRecentHistory(threadId) {
    const result = await this.request("thread/turns/list", {
      threadId,
      limit: 10,
      sortDirection: "desc",
      itemsView: "full",
    });
    const entries = (result.data ?? []).slice().reverse();
    const messages = [];
    let totalCharacters = 0;
    for (const entry of entries) {
      const turn = entry.turn ?? entry;
      for (const item of entry.items ?? turn.items ?? []) {
        let message;
        if (item.type === "userMessage") {
          const text = Array.isArray(item.content)
            ? item.content
                .map((part) =>
                  part.type === "text"
                    ? (part.text ?? "")
                    : part.type === "image" || part.type === "localImage"
                      ? "[Image attachment]"
                      : "",
                )
                .filter(Boolean)
                .join("\n")
            : "";
          if (text) {
            message = { id: item.id, role: "user", kind: "text", text, time: "" };
          }
        } else if (item.type === "agentMessage" && item.text) {
          message = {
            id: item.id,
            role: "assistant",
            kind: "text",
            text: item.text,
            time: "",
          };
        }
        if (!message) continue;
        const remainingCharacters = 30_000 - totalCharacters;
        if (remainingCharacters <= 0) break;
        message.text = message.text.slice(0, remainingCharacters);
        totalCharacters += message.text.length;
        messages.push(message);
      }
    }
    return messages.slice(-60);
  }

  async discoverThreads({ projects = [], includeAll = false } = {}) {
    await this.connect();
    const results = [];
    const candidates = [];
    if (includeAll) {
      try {
        let cursor;
        do {
          const page = await this.request("thread/list", {
            limit: 100,
            sortKey: "updated_at",
            sourceKinds: ["cli", "vscode", "appServer"],
            ...(cursor ? { cursor } : {}),
          });
          candidates.push(...(page.data ?? []).map((thread) => ({ thread })));
          cursor = page.nextCursor;
        } while (cursor);
      } catch (error) {
        return [{ error: error.message }];
      }
    } else {
      for (const project of projects) {
        if (!project.cwd) continue;
        try {
          let cursor;
          do {
            const page = await this.request("thread/list", {
              cwd: project.cwd,
              limit: 100,
              sortKey: "updated_at",
              sourceKinds: ["cli", "vscode", "appServer"],
              ...(cursor ? { cursor } : {}),
            });
            candidates.push(...(page.data ?? []).map((thread) => ({ thread, project })));
            cursor = page.nextCursor;
          } while (cursor);
        } catch (error) {
          results.push({ projectId: project.id, error: error.message });
        }
      }
    }

    const seen = new Set();
    for (const candidate of candidates) {
      const thread = candidate.thread;
      if (typeof thread.id !== "string" || seen.has(thread.id)) continue;
      seen.add(thread.id);
      const existingChatId = this.threadChats.get(thread.id);
      const chatId = existingChatId ?? `codex-${thread.id}`;
      this.threadChats.set(thread.id, chatId);
      try {
        const details = await this.request("thread/read", { threadId: thread.id });
        const cwd =
          candidate.project?.cwd ??
          thread.cwd ??
          thread.workingDirectory ??
          details.thread?.cwd ??
          details.thread?.workingDirectory ??
          null;
        const project =
          candidate.project ??
          projects.find((item) => item.cwd && this.samePath(item.cwd, cwd)) ??
          this.workspaceProject(cwd);
        let messages = [];
        try {
          messages = await this.loadRecentHistory(thread.id);
        } catch {
          // Keep the thread available if its stored history cannot be read.
        }
        results.push({
          projectId: project.id,
          projectName: project.name,
          chatId,
          threadId: thread.id,
          cwd,
          title: thread.name ?? thread.preview ?? "Codex chat",
          preview: thread.preview ?? "",
          messages,
          status: details.thread?.status ?? thread.status ?? { type: "idle" },
        });
      } catch (error) {
        this.threadChats.delete(thread.id);
        results.push({ threadId: thread.id, error: error.message });
      }
    }
    return results;
  }

  samePath(left, right) {
    if (typeof left !== "string" || typeof right !== "string") return false;
    return (
      path.resolve(left).toLocaleLowerCase() === path.resolve(right).toLocaleLowerCase()
    );
  }

  workspaceProject(cwd) {
    if (!cwd) return { id: "codex-unassigned", name: "Codex chats", cwd: null };
    const normalized = path.resolve(cwd);
    const id = crypto
      .createHash("sha256")
      .update(normalized.toLowerCase())
      .digest("hex")
      .slice(0, 16);
    return {
      id: `workspace-${id}`,
      name: path.basename(normalized) || normalized,
      cwd: normalized,
    };
  }

  resolveApproval(requestId, decision) {
    const method = this.approvals.get(requestId);
    if (!method) return false;

    const allowedDecisions = ["accept", "acceptForSession", "decline", "cancel"];
    if (!allowedDecisions.includes(decision)) return false;
    if (method === "item/permissions/requestApproval" && decision !== "decline")
      return false;
    const result =
      method === "item/permissions/requestApproval"
        ? { permissions: [], scope: "turn" }
        : { decision };
    this.write({ id: requestId, result });
    this.approvals.delete(requestId);
    return true;
  }

  fail(error) {
    for (const request of this.pending.values()) {
      clearTimeout(request.timer);
      request.reject(error);
    }
    this.pending.clear();
    this.ready = null;
    this.onEvent({
      method: "companion/disconnected",
      params: { message: error.message },
    });
  }

  stop() {
    for (const threadId of this.pendingImageFiles.keys()) {
      void this.cleanupThreadImages(threadId);
    }
    this.reader?.close();
    this.process?.kill();
    this.reader = null;
    this.process = null;
    this.ready = null;
  }
}

module.exports = { CodexAppServer };
