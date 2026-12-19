import { mkdirSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Role, PersonType, type ContactListQueryDto } from '@pacams/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase, type DatabaseConnection } from '../../src/db/client';
import { RustContactsListAdapter } from '../../src/modules/contacts/rust-adapter';
import { DatabaseContactsService } from '../../src/modules/contacts/service';
import type { ContactActor } from '../../src/modules/contacts/types';
import { Pg17Fixture, contextFor, id, queryCopy } from './pg17-fixture';

// SOURCE ONLY: this suite has never run. Requires the separately supplied live fixture.
describe('real adapter -> private Rust -> PG17', () => {
  let fixture: Pg17Fixture;
  let connection: DatabaseConnection;
  let delegate: DatabaseContactsService;
  let adapter: RustContactsListAdapter;
  const extraAdapters: RustContactsListAdapter[] = [];
  const member = () => fixture.actor(3, Role.Member);
  const leaderA = () => fixture.actor(1, Role.GroupLeader, [1]);
  const leaderB = () => fixture.actor(2, Role.GroupLeader, [2]);
  const admin = () => fixture.actor(4, Role.Admin);
  const call = (target: RustContactsListAdapter, actor: ContactActor, query: ContactListQueryDto = {}, status = 200, attempts = 1) =>
    fixture.record('adapter.list', { actor: structuredClone(actor), query: queryCopy(query) }, status, attempts,
      () => target.list(structuredClone(actor), queryCopy(query)));
  const variant = (config: Partial<typeof fixture.config>) => {
    const a = new RustContactsListAdapter(delegate, { ...fixture.config, ...config });
    extraAdapters.push(a); return a;
  };

  beforeAll(async () => {
    fixture = new Pg17Fixture();
    connection = createDatabase(fixture.databaseUrl('church_node_reference'), { appRole: 'pacams_app' });
    delegate = new DatabaseContactsService(connection.db);
    // No transport or readMetadata overrides. The real delegate uses the actual PG fixture.
    adapter = new RustContactsListAdapter(delegate, fixture.config);
    await fixture.calibrate(() => call(adapter, admin()));
  });
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const a of [adapter, ...extraAdapters]) if (a) try { await a.close(); } catch (e) { errors.push(e); }
    if (connection) try { await connection.close(); } catch (e) { errors.push(e); }
    if (fixture) try { await fixture.close(); } catch (e) { errors.push(e); }
    if (errors.length) throw new AggregateError(errors, 'adapter integration cleanup');
  });

  it('A1 exact role DTO equality, privacy and duplicate-phone UUID identity', async () => {
    const matrix = [
      [fixture.actor(9, Role.SuperAdmin), [1, 2, 3, 4, 5, 6, 9]],
      [admin(), [1, 2, 3, 4, 5, 6, 9]], [leaderA(), [1, 3]], [leaderB(), [2, 3]], [member(), [3]],
    ] as const;
    for (const [actor, ids] of matrix) {
      const actual = await call(adapter, actor);
      const reference = await connection.withRlsContext(contextFor(actor), () => delegate.list(structuredClone(actor), {}));
      expect(actual).toEqual(reference);
      expect(Object.keys(actual).sort()).toEqual(['items', 'pagination']);
      expect(actual.items.map(item => item.id)).toEqual(ids.map(n => id(1, n)));
      expect(actual.pagination).toEqual({ page: 1, pageSize: 20, total: ids.length, totalPages: 1 });
      for (const item of actual.items) {
        expect(Object.keys(item).sort()).toEqual(['displayName', 'groupIds', 'id', 'personType', actor.roles.includes(Role.Member) ? 'maskedPhone' : 'primaryPhone'].sort());
      }
      if (actor.roles.includes(Role.Member)) {
        const privatePhone = fixture.sql(`SELECT phone FROM public.person_phones WHERE person_id='${id(1, 3)}' ORDER BY is_primary DESC,id LIMIT 1`);
        expect(actual.items[0]).toMatchObject({ id: id(1, 3), maskedPhone: privatePhone.slice(0, 3) + '****' + privatePhone.slice(-4) });
        expect(JSON.stringify(actual)).not.toContain(privatePhone);
        expect(actual.items[0]).not.toHaveProperty('primaryPhone');
      } else if (ids.length === 7) {
        const first = actual.items[0]; const second = actual.items[1];
        expect(first?.id).not.toBe(second?.id);
        expect(first).toHaveProperty('primaryPhone');
        expect((first as { primaryPhone: string }).primaryPhone).toBe((second as { primaryPhone: string }).primaryPhone);
        expect(actual.items.find(item => item.id === id(1, 9))).toHaveProperty('primaryPhone', null);
      }
    }
  });

  it('A1 exact filters, page bounds, inactive-group projection and wrong-group intersection', async () => {
    const cases: [ContactActor, ContactListQueryDto, number[], number][] = [
      [admin(), { page: 2, pageSize: 2 }, [3, 4], 7], [admin(), { page: 9, pageSize: 2 }, [], 7],
      [admin(), { group: id(2, 3) }, [4], 1], [leaderA(), { group: id(2, 2) }, [3], 1],
      [leaderA(), { group: id(2, 2), q: 'Bob' }, [], 0],
      [fixture.actor(1, Role.GroupLeader), {}, [], 0], [member(), { q: 'Bob' }, [], 0],
      [admin(), { q: '_100%' }, [4], 1], [admin(), { q: '\\' }, [4], 1],
      [admin(), { q: '  BOB  ' }, [2], 1],
      [admin(), { type: PersonType.GospelFriend }, [3], 1],
    ];
    for (const [actor, query, ids, total] of cases) {
      const actual = await call(adapter, actor, query);
      const reference = await connection.withRlsContext(contextFor(actor), () => delegate.list(structuredClone(actor), queryCopy(query)));
      expect(actual).toEqual(reference);
      expect(actual.items.map(item => item.id)).toEqual(ids.map(n => id(1, n)));
      expect(actual.pagination.total).toBe(total);
      if (query.group === id(2, 3)) expect(actual.items[0]?.groupIds).toEqual([]);
    }
  });

  it('A2 unknown or empty roles deny locally; mixed unknown reaches real Rust400 mapped502', async () => {
    await fixture.zeroRustSql(async () => {
      for (const roles of [[], ['owner']] as string[][]) {
        const actor = member(); actor.roles = roles as Role[];
        await expect(call(adapter, actor, {}, 403, 0)).rejects.toMatchObject({ statusCode: 403, code: 'CONTACTS_BACKEND_FORBIDDEN' });
      }
      const mixed = member(); mixed.roles = [Role.Member, 'owner' as Role];
      await expect(call(adapter, mixed, {}, 502, 1)).rejects.toMatchObject({ statusCode: 502, code: 'CONTACTS_BACKEND_UNAVAILABLE' });
    });
  });

  it('A3 real missing/file/wrong-configured-UID metadata denies before HTTP without chmod', async () => {
    const directory = join(fixture.context.fixtureRoot, 'adapter-metadata');
    mkdirSync(directory, { mode: 0o700 });
    const file = join(directory, 'file'); writeFileSync(file, 'synthetic metadata negative', { mode: 0o600, flag: 'wx' });
    try {
      await fixture.zeroRustSql(async () => {
        for (const a of [variant({ socketPath: join(directory, 'missing') }), variant({ socketPath: file }), variant({ expectedUid: 998 })]) {
          await expect(call(a, member(), {}, 502, 0)).rejects.toMatchObject({ statusCode: 502 });
        }
      });
    } finally { rmSync(file); rmdirSync(directory); }
  });

  it('A4 real remote403 and response-cap500 map without Node delegate fallback', async () => {
    const nil = member(); nil.personId = id(0, 0);
    await fixture.zeroRustSql(async () => {
      await expect(call(adapter, nil, {}, 403)).rejects.toMatchObject({ statusCode: 403 });
    });
    // Required separate real immutable binary fixture has max_response_bytes=16.
    const capped = variant({ socketPath: fixture.context.responseCapSocket });
    await expect(call(capped, admin(), {}, 502)).rejects.toMatchObject({ statusCode: 502 });
    // An unintended Node fallback would use the scoped proxy without withRlsContext
    // and/or alter this outcome; native attempt count remains exactly one.
  });

  it('A5 real pool1 A-B-A reuses backend and leaves no open transaction', async () => {
    const pids: number[] = [];
    for (const [actor, ids] of [[leaderA(), [1, 3]], [leaderB(), [2, 3]], [leaderA(), [1, 3]]] as const) {
      const response = await call(adapter, actor);
      expect(response.items.map(item => item.id)).toEqual(ids.map(n => id(1, n)));
      const session = await fixture.idle(); expect(session.unix_socket).toBe(true); pids.push(session.pid);
    }
    expect(new Set(pids).size).toBe(1);
    console.log(JSON.stringify({ kind: 'actual_A_B_A_backend_pids', pids, GUC_visibility: 'NOT_DIRECTLY_OBSERVED' }));
  });

  it('A4 A5 real Rust deadline maps502, shorter Node timeout504 and close503 recover', async () => {
    for (const mode of ['remote', 'local', 'close'] as const) {
      const a = mode === 'remote' ? adapter : variant({ timeoutMs: mode === 'local' ? 250 : 5000 });
      const expected = mode === 'remote' ? 502 : mode === 'local' ? 504 : 503;
      await fixture.locked(async () => {
        const pending = call(a, leaderA(), {}, expected);
        const outcome = pending.then(value => ({ value }), error => ({ error }));
        await fixture.blocked();
        if (mode === 'close') await a.close();
        expect(await outcome).toMatchObject({ error: { statusCode: expected } });
      });
      if (mode === 'close') await expect(call(a, member(), {}, 503, 0)).rejects.toMatchObject({ statusCode: 503 });
      const recovered = await call(adapter, member());
      expect(recovered.items.map(item => item.id)).toEqual([id(1, 3)]);
      expect(recovered.items[0]).not.toHaveProperty('primaryPhone');
      await fixture.idle();
    }
  });
});
