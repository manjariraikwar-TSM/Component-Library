import "dotenv/config";
import fetch from "node-fetch";
import readline from "readline";

const methods = {};

const GITHUB_HEADERS = {
  Authorization: `token ${process.env.GITHUB_TOKEN}`,
  Accept: "application/vnd.github+json",
};

async function githubFetch(url) {
  const res = await fetch(url, { headers: GITHUB_HEADERS });
  if (!res.ok) {
    throw new Error(`${res.status} ${res.statusText}`);
  }
  return res.json();
}

async function fetchRawFile(owner, repo, path, branch = "main") {
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`;
  return fetch(url).then((r) => r.text());
}

// REAL searchCode implementation
methods.searchCode = async ({
  query,
  language = "TypeScript",
  per_page = 5,
  repo,
  repos = [],
  branch = "main",
  mode = "and", //("and" | "or")
}) => {
  // Normalize repos
  const repoList = [];
  if (repo) repoList.push(repo);
  if (Array.isArray(repos)) repoList.push(...repos);

  if (repoList.length === 0) {
    throw new Error("At least one repo must be provided");
  }

  const keywords = query
    .split(/\s+/)
    .map((k) => k.trim())
    .filter(Boolean);

  const searchQuery =
    mode === "or" ? keywords.join(" OR ") : keywords.join(" ");

  const allResults = [];

  //Loop over each repo
  for (const currentRepo of repoList) {
    // GitHub search (NOT for regex)
    if (mode !== "regex") {
      const searchUrl = `https://api.github.com/search/code?q=${encodeURIComponent(
        searchQuery
      )}+language:${language}+repo:${currentRepo}&per_page=${per_page}`;

      const res = await fetch(searchUrl, { headers: GITHUB_HEADERS });
      const data = await res.json();

      console.error(
        `GitHub search result for ${currentRepo}:`,
        JSON.stringify(data, null, 2)
      );

      if (data.total_count > 0) {
        const repoResults = await Promise.all(
          data.items.map(async (item) => {
            const rawUrl = item.html_url
              .replace("github.com", "raw.githubusercontent.com")
              .replace("/blob/", "/");

            const code = await fetch(rawUrl).then((r) => r.text());

            return {
              filePath: item.path,
              code,
              language: item.language,
              metadata: {
                repo: item.repository.full_name,
                stars: item.repository.stargazers_count,
                source: "github-search",
                url: `https://github.com/${item.repository.full_name}/blob/${branch}/${item.path}`,
              },
            };
          })
        );

        allResults.push(...repoResults);
        continue;
      }
    }

    // Fallback per repo (AND / OR / REGEX)
    console.error(
      `No search results — running repo scan fallback for ${currentRepo}`
    );

    const fallbackResults = await scanRepoFallback({
      repo: currentRepo,
      branch,
      query,
      keywords,
      mode,
    });

    allResults.push(...fallbackResults);
  }

  return allResults;
};

//JSON-RPC over STDIN
const rl = readline.createInterface({ input: process.stdin });

function formatResults(results) {
  return results.map((r, index) => ({
    index: index + 1,
    filePath: r.filePath,
    repo: r.metadata.repo,
    source:
      r.metadata.source || (r.metadata.fallback ? "repo-scan" : "unknown"),
    preview: r.code
      .split("\n")
      .slice(0, 12)
      .map((line, i) => `${i + 1}: ${line}`)
      .join("\n"),
  }));
}

let buffer = "";

rl.on("line", async (line) => {
  buffer += line;

  try {
    const req = JSON.parse(buffer);
    buffer = "";

    if (!methods[req.method]) {
      return console.log(
        JSON.stringify({
          jsonrpc: "2.0",
          id: req.id,
          error: { code: -32601, message: "Method not found" },
        })
      );
    }

    const result = await methods[req.method](req.params);

    const response = {
      jsonrpc: "2.0",
      id: req.id,
      result: formatResults(result),
    };

    console.log(JSON.stringify(response));
  } catch (e) {
    //Ignore until JSON becomes complete
  }
});

async function scanRepoFallback({ repo, branch, keywords, mode, query }) {
  const [owner, repoName] = repo.split("/");
  let regex = null;

  if (mode === "regex") {
    try {
      regex = new RegExp(query, "i");
    } catch (err) {
      throw new Error("Invalid regex pattern");
    }
  }

  //Get full repo tree
  const treeUrl = `https://api.github.com/repos/${owner}/${repoName}/git/trees/${branch}?recursive=1`;
  const treeData = await githubFetch(treeUrl);

  //Filter TS/TSX files
  const files = treeData.tree.filter(
    (f) =>
      f.type === "blob" && (f.path.endsWith(".ts") || f.path.endsWith(".tsx"))
  );

  const results = [];

  //Read & search files
  for (const file of files) {
    const code = await fetchRawFile(owner, repoName, file.path, branch);

    let matched = false;

    if (mode === "regex" && regex) {
      matched = regex.test(code);
    } else if (mode === "or") {
      matched = keywords.some((k) => code.includes(k));
    } else {
      matched = keywords.every((k) => code.includes(k));
    }

    if (matched) {
      results.push({
        filePath: file.path,
        code,
        language: "TypeScript",
        metadata: {
          repo,
          fallback: true,
        },
      });
    }
  }

  return results;
}

console.log("Custom MCP GitHub Server running over stdio");

//Multiple keyword search
// echo '{"jsonrpc":"2.0","id":2,"method":"searchCode","params":{
//   "query":"dropdownVariants App.tsx",
//   "mode":"or",
//   "repo":"YashSoni-TSM/Code-Universe-FE"
// }}' | node mcp-server.mjs

// echo '{"jsonrpc":"2.0","id":1,"method":"searchCode","params":{
//   "query":"dropdownVariants SelectionScreen",
//   "repo":"YashSoni-TSM/Code-Universe-FE"
// }}' | node mcp-server.mjs

//Regex search
// echo '{"jsonrpc":"2.0","id":1,"method":"searchCode","params":{"query":"useState useEffect","repo":"YashSoni-TSM/Code-Universe-FE"}}' \
// | node mcp-server.mjs


//Multiple repos scan
// echo '{
//   "jsonrpc": "2.0",
//   "id": 1,
//   "method": "searchCode",
//   "params": {
//     "query": "useState useEffect",
//     "repos": [
//       "YashSoni-TSM/Code-Universe-FE",
//       "YashSoni-TSM/Code-Universe-BE"
//     ],
//     "mode": "and"
//   }
// }' | node mcp-server.mjs