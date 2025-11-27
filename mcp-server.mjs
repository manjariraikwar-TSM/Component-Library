import 'dotenv/config';
import fetch from 'node-fetch';
import readline from 'readline';

const methods= {};

// REAL searchCode implementation
methods.searchCode = async ({ query, language, per_page = 5 }) => {
  const res = await fetch(
    `https://api.github.com/search/code?q=${encodeURIComponent(
      query
    )}+language:${language}&per_page=${per_page}`,
    {
      headers: {
        Authorization: `token ${process.env.GITHUB_TOKEN}`,
        Accept: 'application/vnd.github+json',
      },
    }
  );

  const data = await res.json();

  return Promise.all(
    data.items.map(async (item) => {
      const rawUrl = item.html_url
        .replace('github.com', 'raw.githubusercontent.com')
        .replace('/blob/', '/');

      const code = await fetch(rawUrl).then(r => r.text());

      return {
        filePath: item.path,
        code,
        language: item.language,
        metadata: {
          repo: item.repository.full_name,
          stars: item.repository.stargazers_count,
        },
      };
    })
  );
};

//JSON-RPC over STDIN
const rl = readline.createInterface({ input: process.stdin });

rl.on('line', async (line) => {
  try {
    const req = JSON.parse(line);

    if (!methods[req.method]) {
      const error = {
        jsonrpc: '2.0',
        id: req.id,
        error: { code: -32601, message: 'Method not found' },
      };
      return console.log(JSON.stringify(error));
    }

    const result = await methods[req.method](req.params);
    const response = {
      jsonrpc: '2.0',
      id: req.id,
      result,
    };
    console.log(JSON.stringify(response));
  } catch (e) {
    console.log(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error' },
      })
    );
  }
});

console.log('Custom MCP GitHub Server running over stdio');