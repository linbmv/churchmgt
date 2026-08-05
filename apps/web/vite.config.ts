import { fileURLToPath, URL } from 'node:url';

import legacy from '@vitejs/plugin-legacy';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    vue(),
    legacy({
      targets: ['defaults', 'Android >= 6', 'iOS >= 11'],
      modernPolyfills: true,
      renderLegacyChunks: true,
    }),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.svg'],
      manifest: {
        name: '泛亚基督徒聚会管理系统',
        short_name: '泛亚聚会管理',
        description: '联系人、聚会、签到与探访管理',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#f5f7f6',
        theme_color: '#176b52',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,ico,png,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/(?:api|auth)\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /\/contacts\/[^/]+\/?$/.test(url.pathname),
            handler: 'NetworkOnly',
            options: {
              fetchOptions: { cache: 'no-store' },
            },
          },
          {
            urlPattern: ({ url }) => /\/contacts\/[^/]+\/reveal\/?$/.test(url.pathname),
            method: 'POST',
            handler: 'NetworkOnly',
            options: {
              fetchOptions: { cache: 'no-store' },
            },
          },
          {
            urlPattern: ({ url }) => /\/contacts\/?$/.test(url.pathname),
            handler: 'NetworkFirst',
            options: {
              cacheName: 'pacams-contact-summaries-v1',
              networkTimeoutSeconds: 5,
              expiration: {
                maxAgeSeconds: 24 * 60 * 60,
                maxEntries: 100,
                purgeOnQuotaError: true,
              },
              plugins: [
                {
                  cacheKeyWillBeUsed: async ({ request }) => {
                    const authorization = request.headers.get('Authorization') ?? '';
                    const payloadSegment = authorization.replace(/^Bearer\s+/i, '').split('.')[1];
                    if (!payloadSegment) return request;

                    let scopeIdentity = '';
                    try {
                      const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
                      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
                      const payload = JSON.parse(atob(padded));
                      if (typeof payload.sub !== 'string') return request;
                      scopeIdentity = JSON.stringify({
                        sub: payload.sub,
                        roles: payload.roles,
                        assignments: payload.assignments,
                      });
                    } catch {
                      return request;
                    }

                    const digest = await crypto.subtle.digest(
                      'SHA-256',
                      new TextEncoder().encode(scopeIdentity),
                    );
                    const userKey = Array.from(new Uint8Array(digest), (byte) =>
                      byte.toString(16).padStart(2, '0'),
                    )
                      .join('')
                      .slice(0, 24);
                    const cacheUrl = new URL(request.url);
                    cacheUrl.searchParams.set('__pacams_user', userKey);
                    return cacheUrl.toString();
                  },
                },
                {
                  cacheWillUpdate: async ({ request, response }) => {
                    if (!request.headers.has('Authorization') || !response.ok) return null;

                    try {
                      const authorization = request.headers.get('Authorization') ?? '';
                      const payloadSegment = authorization.replace(/^Bearer\s+/i, '').split('.')[1];
                      if (!payloadSegment) return null;
                      const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
                      const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
                      const tokenPayload = JSON.parse(atob(padded));
                      if (typeof tokenPayload.sub !== 'string') return null;

                      const data = await response.clone().json();
                      if (!data || !Array.isArray(data.items) || !data.pagination) return null;

                      const items = data.items.flatMap((item: unknown) => {
                        if (!item || typeof item !== 'object') return [];
                        const source = item as Record<string, unknown>;
                        if (
                          typeof source.id !== 'string' ||
                          typeof source.displayName !== 'string'
                        ) {
                          return [];
                        }

                        const storedPhone =
                          typeof source.maskedPhone === 'string'
                            ? source.maskedPhone
                            : typeof source.primaryPhone === 'string'
                              ? source.primaryPhone
                              : null;
                        const phone = storedPhone?.replace(/\s+/g, '') ?? null;
                        const maskedPhone =
                          !phone || phone.includes('****')
                            ? phone
                            : phone.length < 7
                              ? '****'
                              : `${phone.slice(0, 3)}****${phone.slice(-4)}`;

                        return [
                          {
                            id: source.id,
                            displayName: source.displayName,
                            groupIds: Array.isArray(source.groupIds)
                              ? source.groupIds.filter((id): id is string => typeof id === 'string')
                              : [],
                            maskedPhone,
                          },
                        ];
                      });
                      const pagination = data.pagination as Record<string, unknown>;
                      const headers = new Headers(response.headers);
                      headers.set('Cache-Control', 'no-store');
                      headers.set('Content-Type', 'application/json; charset=utf-8');
                      headers.delete('Set-Cookie');

                      return new Response(
                        JSON.stringify({
                          items,
                          pagination: {
                            page: pagination.page,
                            pageSize: pagination.pageSize,
                            total: pagination.total,
                            totalPages: pagination.totalPages,
                          },
                        }),
                        {
                          status: response.status,
                          statusText: response.statusText,
                          headers,
                        },
                      );
                    } catch {
                      return null;
                    }
                  },
                },
              ],
            },
          },
          {
            urlPattern: ({ request }) => request.destination === '',
            handler: 'NetworkOnly',
            options: {
              fetchOptions: { cache: 'no-store' },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
