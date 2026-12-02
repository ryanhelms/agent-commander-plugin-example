// A starter Agent Commander plugin with no dependencies. It speaks MCP over
// stdio plus the agentcommander/page/* messages. Commander draws the page
// from the tree below; this process only answers requests and pushes data.
// Write only protocol messages to stdout. Write logs to stderr.
import { createInterface } from "node:readline";
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync(new URL("./plugin.json", import.meta.url), "utf8"));
const ID = manifest.id;
const PAGE = `${ID}.notes`;
const SOURCES = { figures: `${ID}.figures`, notes: `${ID}.list`, selected: `${ID}.selected` };
const MCP_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_NOTES = 50;

const notes = [];
let next = 1;
let selected = null;

function send(message) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
}

// Sets one data source's value. The host keeps the last value of each source.
function push(source, value) {
  send({ method: "agentcommander/page/data", params: { source, value } });
}

function figures() {
  return { facts: [{ label: "Notes", value: String(notes.length) }] };
}

function list() {
  return selected ? { items: notes, selection: selected } : { items: notes };
}

function inspector() {
  const note = notes.find((n) => n.id === selected);
  if (!note) return { fields: [], text: "" };
  return { fields: [{ label: "ID", value: note.id }, { label: "Added", value: note.time }], text: note.detail };
}

function pushAll() {
  push(SOURCES.figures, figures());
  push(SOURCES.notes, list());
  push(SOURCES.selected, inspector());
}

function tree() {
  return {
    title: "Notes",
    nodes: [
      {
        kind: "page_header",
        kicker: manifest.name,
        title: "Notes",
        subtitle: "Press Add note to add one. Select a note to see it.",
        actions: [{ label: "Add note", symbol: "plus", command: `${ID}.add`, args: { title: "New note" } }],
      },
      { kind: "fact_column", source: SOURCES.figures },
      { kind: "live_list", source: SOURCES.notes, command: `${ID}.select`, empty: "No notes yet" },
      { kind: "aside", title: "Note", children: [{ kind: "inspector", source: SOURCES.selected, format: "plain" }] },
    ],
  };
}

function command({ command, args = {} }) {
  switch (command) {
    case `${ID}.add`: {
      const id = `n${next++}`;
      const title = typeof args.title === "string" ? args.title.slice(0, 200) : "Note";
      notes.unshift({ id, title, detail: `Note ${id}`, time: new Date().toISOString() });
      notes.length = Math.min(notes.length, MAX_NOTES);
      pushAll();
      return { added: id };
    }
    case `${ID}.select`: {
      if (!notes.some((n) => n.id === args.id)) throw rpcError(-32602, `no note ${args.id}`);
      selected = args.id;
      push(SOURCES.notes, list());
      push(SOURCES.selected, inspector());
      return { selected };
    }
    default:
      throw rpcError(-32602, `unknown command ${command}`);
  }
}

function rpcError(code, message) {
  return Object.assign(new Error(message), { code });
}

function handle({ method, params = {} }) {
  switch (method) {
    case "initialize":
      return {
        // Answer the offered MCP version when it is known, else the newest one.
        protocolVersion: MCP_VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : MCP_VERSIONS[0],
        capabilities: { experimental: { agentcommander: { api: "1" } } },
        serverInfo: { name: ID, version: manifest.version },
      };
    case "ping":
      return {};
    case "agentcommander/page/render":
      if (params.page !== PAGE) throw rpcError(-32602, `no page ${params.page}`);
      return { tree: tree(), data: { [SOURCES.figures]: figures(), [SOURCES.notes]: list(), [SOURCES.selected]: inspector() } };
    case "agentcommander/page/command":
      return command(params);
    case "agentcommander/page/open":
    case "agentcommander/page/close":
      // Notifications: no reply. Start or stop live updates here if you add any.
      return undefined;
    default:
      // Notifications such as notifications/initialized need no reply;
      // an unknown request gets -32601.
      if (method.startsWith("notifications/")) return undefined;
      throw rpcError(-32601, `method not found: ${method}`);
  }
}

const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  if (!message.method) return; // a reply to a request this plugin never sends
  try {
    const result = handle(message);
    if (message.id !== undefined) send({ id: message.id, result: result ?? {} });
  } catch (error) {
    if (message.id !== undefined) send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } });
  }
});
// Commander closes stdin to stop the plugin.
input.on("close", () => process.exit(0));
