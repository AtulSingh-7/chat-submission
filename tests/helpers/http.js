const app = require('../../src/app');

function startServer() {
  const server = app.listen(0);

  async function api(method, path, options = {}) {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    if (options.userId != null) {
      headers['X-User-Id'] = String(options.userId);
    }

    const response = await fetch(
      `http://127.0.0.1:${server.address().port}${path}`,
      {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
      }
    );

    const text = await response.text();
    const body = text ? JSON.parse(text) : null;

    return { status: response.status, body };
  }

  function close() {
    return new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });
  }

  return { api, close };
}

module.exports = { startServer };
