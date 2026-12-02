import worker from '../server/worker.mjs';

export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/api/amine') {
      const route = url.searchParams.get('__route') || '';
      if (!/^(?:api|media)\/[a-z0-9./-]+$/.test(route) || route.split('/').some(segment => segment === '.' || segment === '..')) {
        return new Response(null, { status:404 });
      }
      url.pathname = '/' + route;
      url.searchParams.delete('__route');
      return worker.fetch(new Request(url, request), process.env);
    }
    return worker.fetch(request, process.env);
  }
};
