// mcp-test.ts
// import fetch from "node-fetch";
import "dotenv/config";
const { spawn } = require("child_process");

async function fetchRawContent(htmlUrl: string): Promise<string> {
  const rawUrl = htmlUrl
    .replace("github.com", "raw.githubusercontent.com")
    .replace("/blob/", "/");
  const res = await fetch(rawUrl);
  return await res.text();
}

function ensureEnvVar(name: string): string {
  const val = process.env[name];
  if (!val) {
    console.error(`Missing required env var ${name}. Set it and re-run.`);
    process.exit(1);
  }
  return val;
}

// ensure token exists (will exit if missing)
ensureEnvVar("GITHUB_TOKEN");

// const mcp = spawn("npx", ["@modelcontextprotocol/server-github"], {
//   stdio: ["pipe", "pipe", "inherit"],
//   env: {
//     ...process.env,
//     // explicit: ensure a string is passed (we already checked above)
//     GITHUB_TOKEN: process.env.GITHUB_TOKEN as string,
//   },
// });

const mcp = spawn('ts-node', ['mcp-server.ts'], {
    stdio: ['pipe', 'pipe', 'inherit'],
  });

// Build the JSON-RPC request
// const request = {
//   jsonrpc: "2.0",
//   id: Date.now(),
//   method: "searchCode",
//   params: {
//     query: "repo:your-org/code-universe-auth-modules express login",
//     language: "TypeScript",
//     per_page: 5,
//   },
// };
// const request = {
//   jsonrpc: "2.0",
//   id: Date.now(),
//   method: "ping",
//   params: {},
// };
// const request = {
//   jsonrpc: "2.0",
//   id: Date.now(),
//   method: "system.listMethods",
//   params: {}
// };

// const request = {
//   jsonrpc: "2.0",
//   id: Date.now(),
//   method: "searchCode",
//   params: {
//     query: "repo:your-org/code-universe-auth-modules express login",
//     language: "TypeScript",
//     per_page: 5,
//   },
// };

const request = {
  jsonrpc: "2.0",
  id: Date.now(),
  method: "searchCode",
  params: {
    query: "repo:YashSoni-TSM/Code-Universe-FE button",
    language: "TypeScript",
    per_page: 5,
  },
};

const methods: { [key: string]: (params: any) => Promise<any> } = {};

methods["searchCode"] = async (params) => {
  const { query, language, per_page = 5 } = params;

  // call GitHub Search API
  const res = await fetch(
    `https://api.github.com/search/code?q=${encodeURIComponent(
      query
    )}+language:${language}&per_page=${per_page}`,
    {
      headers: { Authorization: `token ${process.env.GITHUB_TOKEN}` },
    }
  );
  const data = await res.json();

  // extract useful info
  const snippets = await Promise.all(
    data.items.map(async (item: any) => ({
      filePath: item.path,
      code: await fetchRawContent(item.html_url),
      language: item.language,
      metadata: {
        repo: item.repository.full_name,
        stars: item.repository.stargazers_count,
      },
    }))
  );

  return snippets;
};

// Write a newline-delimited JSON-RPC request to MCP stdin
mcp.stdin.write(JSON.stringify(request) + "\n");

// MCP can write multiple messages to stdout — buffer and print them as they arrive
mcp.stdout.on("data", (data: Buffer) => {
  // The server may emit multiple newline-delimited JSON objects;
  // print raw output so you can inspect the actual JSON-RPC response(s).
  const text = data.toString();
  console.log("=== MCP STDOUT CHUNK ===");
  console.log(text);
  try {
    // Attempt to parse (if server sent a single JSON object)
    const parsed = JSON.parse(text);
    console.log("Parsed JSON:", JSON.stringify(parsed, null, 2));
  } catch {
    // Not always valid JSON (could be partial chunk) — OK to ignore parsing error here
  }
});

// Log MCP process exit/errors
mcp.on("error", (err: Error) => {
  console.error("Failed to start MCP server process:", err);
});
mcp.on("exit", (code: number | null, signal: NodeJS.Signals | null) => {
  console.log(`MCP process exited. code=${code}, signal=${signal}`);
});
