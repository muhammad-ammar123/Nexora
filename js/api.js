(function () {
  const apiBase = window.NEXORA_API_BASE ||
    (window.location.port === '5500'
      ? `${window.location.protocol}//${window.location.hostname}:3000/api`
      : '/api');

  async function nexoraApi(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    let response;
    try {
      response = await fetch(`${apiBase}${path}`, {
        ...options,
        headers,
        credentials: 'include'
      });
    } catch (cause) {
      const error = new Error(`Cannot connect to the NEXORA API at ${apiBase}. Start the server and MongoDB, then try again.`);
      error.cause = cause;
      throw error;
    }

    let result = {};
    const isJson = (response.headers.get('content-type') || '').includes('application/json');
    try {
      if (isJson) result = await response.json();
      else if (response.ok) throw new Error('The server returned an invalid response.');
    } catch (cause) {
      if (response.ok) throw cause;
    }
    if (!response.ok) {
      let message = result.error || 'The request could not be completed.';
      if (response.status === 404 && !isJson) {
        message = `NEXORA API not found at ${apiBase}. Open the site through the Express server or keep Live Server on port 5500.`;
      } else if (response.status === 403 && !isJson) {
        message = 'The API rejected this site origin. Check CORS_ORIGINS in server/.env.';
      }
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return result;
  }

  async function nexoraApiDownload(path) {
    let response;
    try {
      response = await fetch(`${apiBase}${path}`, { credentials: 'include' });
    } catch (cause) {
      const error = new Error(`Cannot connect to the NEXORA API at ${apiBase}. Start the server and MongoDB, then try again.`);
      error.cause = cause;
      throw error;
    }

    if (!response.ok) {
      const isJson = (response.headers.get('content-type') || '').includes('application/json');
      let result = {};
      if (isJson) result = await response.json();
      let message = result.error || 'The report could not be downloaded.';
      if (response.status === 404 && !isJson) {
        message = `NEXORA API not found at ${apiBase}. Open the site through the Express server or keep Live Server on port 5500.`;
      } else if (response.status === 403 && !isJson) {
        message = 'The API rejected this site origin. Check CORS_ORIGINS in server/.env.';
      }
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return response.blob();
  }

  window.nexoraApi = nexoraApi;
  window.nexoraApiDownload = nexoraApiDownload;
})();
