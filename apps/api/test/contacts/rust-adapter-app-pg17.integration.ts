import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Role } from '@pacams/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildApp } from '../../src/app';
import type { AccessTokenPayload } from '../../src/modules/identity/types';
import { Pg17Fixture, id } from './pg17-fixture';

// Explicit selection only; real DB wrapper stays enabled (no identityService injection).
describe('real Fastify JWT/RLS outer wrapper with Rust adapter and PG17', () => {
  let fixture: Pg17Fixture;
  let app: FastifyInstance;
  const apps: FastifyInstance[] = [];
  const makeApp = async (timeoutMs = 5000, lifecycle?: string[]) => {
    const instance = buildApp({
      databaseUrl: fixture.databaseUrl('church_node_app'),
      contactsBackend: { ...fixture.config, timeoutMs },
      jwtSecret: randomBytes(32).toString('hex'),
      jwtRefreshSecret: randomBytes(32).toString('hex'),
    });
    if (lifecycle) {
      instance.addHook('onResponse', async () => { lifecycle.push('responseFinished'); });
      instance.addHook('onClose', async () => { lifecycle.push('onClose'); });
    }
    apps.push(instance); await instance.ready(); return instance;
  };
  const claims = (role: Role = Role.GroupLeader): AccessTokenPayload => {
    const actor = role === Role.Member ? fixture.actor(3, role) : fixture.actor(1, role, [1]);
    return { sub: actor.userId, tokenType: 'access', personId: actor.personId, roles: [...actor.roles],
      assignments: actor.assignments.map(assignment => ({ ...assignment })), mustChangePassword: false };
  };
  const inject = (instance: FastifyInstance, tokenClaims: unknown, query = '', status = 200, attempts = 1) =>
    fixture.record('app.inject', { route: '/contacts', query, expectedStatus: status }, status, attempts, () =>
      instance.inject({ method: 'GET', url: '/contacts' + query,
        headers: tokenClaims === null ? {} : { authorization: `Bearer ${instance.jwt.sign(tokenClaims as AccessTokenPayload)}` } }));

  beforeAll(async () => {
    fixture = new Pg17Fixture(); app = await makeApp();
    await fixture.calibrate(async () => {
      const response = await inject(app, claims()); expect(response.statusCode).toBe(200);
      expect(response.json().items.map((item: { id: string }) => item.id)).toEqual([id(1, 1), id(1, 3)]);
    });
  });
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const instance of apps) try { await instance.close(); } catch (e) { errors.push(e); }
    if (fixture) try { await fixture.close(); } catch (e) { errors.push(e); }
    if (errors.length) throw new AggregateError(errors, 'application integration cleanup');
  });

  it('A2 real JWT and query denials precede Rust SQL after positive calibration', async () => {
    const baseline = claims();
    const cases: [unknown, string, number][] = [
      [null, '', 401], [{ ...baseline, tokenType: 'refresh' }, '', 401],
      [{ ...baseline, tokenType: 'mfa' }, '', 401],
      [{ ...baseline, mustChangePassword: true }, '', 403],
      [{ ...baseline, roles: [], assignments: [] }, '', 403],
      [{ ...baseline, roles: ['owner'], assignments: [] }, '', 403],
      [baseline, '?page=0', 400], [baseline, '?pageSize=101', 400],
      [baseline, '?group=invalid', 400], [baseline, '?type=unknown', 400],
    ];
    await fixture.zeroRustSql(async () => {
      for (const [token, query, status] of cases) {
        const response = await inject(app, token === null ? null : structuredClone(token), query, status, 0);
        expect(response.statusCode).toBe(status);
        expect(response.json()).not.toHaveProperty('items');
      }
    });
  });

  it('A2 forged actor/backend query fields cannot widen the authenticated member scope', async () => {
    const response = await inject(app, claims(Role.Member), '?roles=admin&personId=forged&backend=node&socketPath=forged');
    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.json().items.map((item: { id: string }) => item.id)).toEqual([id(1, 3)]);
    expect(response.json().items[0]).toHaveProperty('maskedPhone');
    expect(response.json().items[0]).not.toHaveProperty('primaryPhone');
    await fixture.nodeRecovered();
  });

  it('A6 observes real outer transaction overlapping Rust pool, then success and recovery', async () => {
    let pending: ReturnType<typeof inject> | undefined;
    await fixture.locked(async () => {
      pending = inject(app, claims());
      void pending.catch(() => undefined);
      const observed = await fixture.blocked(true);
      const rust = observed.find(row => row.application_name === fixture.context.rustApplicationName);
      const node = observed.find(row => row.application_name === 'church_node_app' && !row.no_transaction);
      expect(rust).toBeDefined(); expect(node).toBeDefined(); expect(node?.pid).not.toBe(rust?.pid);
    });
    expect((await pending!).statusCode).toBe(200);
    await fixture.idle(); await fixture.nodeRecovered();
  });

  it('A6 real outer wrapper recovers after backend502 and own deadline504', async () => {
    for (const [instance, expected] of [[app, 502], [await makeApp(250), 504]] as const) {
      await fixture.locked(async () => {
        const pending = inject(instance, claims(), '', expected);
        void pending.catch(() => undefined);
        await fixture.blocked(true);
        expect((await pending).statusCode).toBe(expected);
      });
      const recovered = await inject(app, claims(Role.Member));
      expect(recovered.statusCode).toBe(200);
      expect(recovered.json().items.map((item: { id: string }) => item.id)).toEqual([id(1, 3)]);
      await fixture.idle(); await fixture.nodeRecovered();
    }
  });

  it('A6 real pending app.close drains before onClose and releases outer transaction', async () => {
    const events: string[] = [];
    const instance = await makeApp(5000, events);
    let pending: ReturnType<typeof inject> | undefined;
    let closing: Promise<void> | undefined;
    let closed = false;
    let observedNodePids: number[] = [];
    const bounded = async <T,>(promise: Promise<T>, ms: number): Promise<T> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([promise, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('bounded app drain/close deadline')), ms);
        })]);
      } finally { if (timer) clearTimeout(timer); }
    };
    try {
      await fixture.locked(async () => {
        pending = inject(instance, claims());
        void pending.catch(() => undefined);
        const overlap = await fixture.blocked(true);
        observedNodePids = overlap.filter(row => row.application_name === 'church_node_app' && !row.no_transaction).map(row => row.pid);
        expect(observedNodePids.length).toBeGreaterThan(0);
        events.push('closeRequested');
        closing = instance.close().then(() => { closed = true; events.push('closeResolved'); });
        void closing.catch(() => undefined);
        await new Promise<void>(resolve => setTimeout(resolve, 25));
        // Fastify drains the real handler before onClose closes the adapter.
        // This is deliberately different from direct adapter.close returning503.
        expect(closed).toBe(false);
        expect(events).not.toContain('onClose');
      }); // Owner lock is rolled back in helper finally, including assertion failure.
      expect(pending).toBeDefined(); expect(closing).toBeDefined();
      const response = await bounded(pending!, 4000);
      expect(response.statusCode).toBe(200);
      expect(response.json().items.map((item: { id: string }) => item.id)).toEqual([id(1, 1), id(1, 3)]);
      await bounded(closing!, 4000);
      expect(events.indexOf('responseFinished')).toBeGreaterThan(events.indexOf('closeRequested'));
      expect(events.indexOf('onClose')).toBeGreaterThan(events.indexOf('responseFinished'));
      expect(events.indexOf('closeResolved')).toBeGreaterThan(events.indexOf('onClose'));
      await fixture.observedNodeSessionsReleased(observedNodePids);
      const rust = await fixture.idle(); expect(rust.no_transaction).toBe(true);
      const recovered = await inject(app, claims(Role.Member));
      expect(recovered.json().items.map((item: { id: string }) => item.id)).toEqual([id(1, 3)]);
      expect(recovered.json().items[0]).not.toHaveProperty('primaryPhone');
      console.log(JSON.stringify({ kind: 'real_app_drain', events, observedNodePids, rust, GUC_visibility: 'NOT_DIRECTLY_OBSERVED' }));
    } finally {
      // Still bounded if an earlier assertion fails; the external launcher also
      // terminates the entire suite group if test cleanup itself hangs.
      const settled = await Promise.allSettled([
        pending ? bounded(pending.then(() => undefined, () => undefined), 5000) : Promise.resolve(),
        bounded(closing ?? instance.close(), 5000),
      ]);
      const failed = settled.filter((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected');
      if (failed.length) throw new AggregateError(failed.map(outcome => outcome.reason), 'app drain cleanup failed');
    }
  });
});
