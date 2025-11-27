async function fetchRawContent(htmlUrl: string): Promise<string> {
    const rawUrl = htmlUrl.replace('github.com', 'raw.githubusercontent.com').replace('/blob/', '/');
    const res = await fetch(rawUrl);
    return await res.text();
  }