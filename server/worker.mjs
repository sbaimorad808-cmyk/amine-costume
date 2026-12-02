import { ApiError, createApi, isMediaPath } from './api.mjs';
import { hostedServices } from './supabase.mjs';
import { sendRecoveryEmail } from './recovery-mail.mjs';

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    try {
      if (pathname === '/api/auth/send-email') return await sendRecoveryEmail(request, env);
      if (pathname.startsWith('/api/')) {
        const { repo, auth, verifyOrder } = hostedServices(env);
        return await createApi(repo, auth, verifyOrder)(request);
      }
      if (isMediaPath(pathname) && ['GET', 'HEAD'].includes(request.method)) {
        const { repo } = hostedServices(env);
        return new Response(null, { status: 302, headers: { Location: repo.mediaUrl(pathname),
          'Cache-Control': 'public, max-age=300', 'Referrer-Policy': 'no-referrer' } });
      }
      if (pathname.startsWith('/media/')) return new Response(null, { status: 404 });
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response(null, { status: 404 });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError(500, 'server_error');
      return Response.json({ error: failure.code }, { status: failure.status, headers: { 'Cache-Control': 'no-store' } });
    }
  }
};
