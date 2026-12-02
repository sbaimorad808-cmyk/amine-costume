import worker from '../server/worker.mjs';

export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/media/')) {
      url.pathname = url.pathname.slice('/api'.length);
      return worker.fetch(new Request(url, request), process.env);
    }
    return worker.fetch(request, process.env);
  }
};
