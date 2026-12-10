import type { LoxtepClient } from '../../client/loxtep-client.js';
import {
  executeContractUpdate,
  executeExport,
  executeIceberg,
  executePrimaryEntity,
  executeQualityRules,
  executeDeliverySuggestions,
  validateRebuildArgs,
  type CliIo,
} from './data-plane-cmd.js';

function capture(): { io: CliIo; logs: string[]; errors: string[] } {
  const logs: string[] = [];
  const errors: string[] = [];
  return {
    logs,
    errors,
    io: {
      log: line => logs.push(line),
      error: line => errors.push(line),
    },
  };
}

function parse(lines: string[]): Record<string, unknown> {
  return JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
}

function client(overrides: {
  instance_id?: string | null;
  rebuild?: jest.Mock;
  health?: jest.Mock;
  status?: jest.Mock;
  cancel?: jest.Mock;
  enable?: jest.Mock;
  put_config?: jest.Mock;
  set_history?: jest.Mock;
  set_indexes?: jest.Mock;
  trace?: jest.Mock;
  export_events?: jest.Mock;
  get?: jest.Mock;
  updateContract?: jest.Mock;
  qualityGet?: jest.Mock;
  qualitySuggestions?: { request?: jest.Mock; get?: jest.Mock; decide?: jest.Mock };
  consumptionSuggestions?: { request?: jest.Mock; get?: jest.Mock; decide?: jest.Mock };
}): LoxtepClient & { setInstanceId: (id: string | undefined) => void } {
  const state = {
    instance_id: overrides.instance_id === null ? undefined : overrides.instance_id ?? 'instance-a',
  };
  const api = {
    instance_id: state.instance_id,
    setInstanceId(id: string | undefined) {
      state.instance_id = id;
      this.instance_id = id;
    },
    build: {
      data_products: {
        get: overrides.get ?? jest.fn(async () => ({ schema: { entities: [] } })),
        export_events: overrides.export_events ?? jest.fn(),
        consumption_suggestions: {
          request: overrides.consumptionSuggestions?.request ?? jest.fn(),
          get: overrides.consumptionSuggestions?.get ?? jest.fn(),
          decide: overrides.consumptionSuggestions?.decide ?? jest.fn(),
        },
        iceberg: {
          rebuild: overrides.rebuild ?? jest.fn(),
          health: overrides.health ?? jest.fn(async () => ({})),
          status: overrides.status ?? jest.fn(async () => ({})),
          cancel: overrides.cancel ?? jest.fn(),
          enable: overrides.enable ?? jest.fn(),
          put_config: overrides.put_config ?? jest.fn(),
          files: jest.fn(),
          snapshots: jest.fn(),
          set_history: overrides.set_history ?? jest.fn(),
          set_indexes: overrides.set_indexes ?? jest.fn(async (id: string, p: object) => ({ data_product_id: id, ...p })),
          trace: overrides.trace ?? jest.fn(),
        },
      },
    },
    define: {
      data_contracts: {
        update: overrides.updateContract ?? jest.fn(async () => ({ contract_id: 'c-1' })),
      },
      quality_rules: {
        get: overrides.qualityGet ?? jest.fn(),
        suggestions: {
          request: overrides.qualitySuggestions?.request ?? jest.fn(),
          get: overrides.qualitySuggestions?.get ?? jest.fn(),
          decide: overrides.qualitySuggestions?.decide ?? jest.fn(),
        },
        list: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
    },
  };
  return api as unknown as LoxtepClient & { setInstanceId: (id: string | undefined) => void };
}

describe('validateRebuildArgs', () => {
  it('rejects omitted scope, relative windows, and a real rebuild without confirm', () => {
    const missing = validateRebuildArgs(['rebuild', 'dp']);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('scope_required');
    for (const mode of ['start', 'all', 'now', '1h', '30d', 'checkpoint', 'start_of_queue']) {
      const rejected = validateRebuildArgs(['--backfill-from', mode, '--confirm']);
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.code).toBe('unsupported_scope');
    }
    const unconfirmed = validateRebuildArgs(['--backfill-from', 'z/1']);
    expect(unconfirmed.ok).toBe(false);
    if (!unconfirmed.ok) expect(unconfirmed.code).toBe('confirm_required');
  });

  it('accepts z/ and a longer z/ eid, and keeps an end checkpoint', () => {
    const direct = validateRebuildArgs(['--backfill-from', 'z/2026/10/10/1', '--confirm']);
    expect(direct.ok && direct.body).toMatchObject({
      confirm: true,
      backfill_from: 'z/2026/10/10/1',
      dry_run: false,
    });
    expect(direct.ok && direct.end_bound).toBe('evergreen');

    const start = validateRebuildArgs(['--backfill-from', 'z/', '--confirm']);
    expect(start.ok && start.body.backfill_from).toBe('z/');

    const bounded = validateRebuildArgs([
      '--backfill-from',
      'z/',
      '--end-checkpoint',
      'z/9',
      '--dry-run',
    ]);
    expect(bounded.ok && bounded.body).toEqual({
      confirm: true,
      backfill_from: 'z/',
      end_checkpoint: 'z/9',
      dry_run: true,
    });
    expect(bounded.ok && bounded.end_bound).toBe('checkpoint');

    const badEnd = validateRebuildArgs(['--backfill-from', 'z/1', '--end-checkpoint', 'latest', '--confirm']);
    expect(badEnd.ok).toBe(false);
    if (!badEnd.ok) expect(badEnd.code).toBe('invalid_end_checkpoint');
  });
});

describe('executeIceberg', () => {
  it('sends a read-only dry run without --confirm and keeps the accepted job id', async () => {
    const rebuild = jest.fn(async () => ({
      job_id: 'job-1',
      status: 'dry_run',
      queue_name: 'q-events',
      data_product_id: 'dp-1',
    }));
    const { io, logs } = capture();
    const code = await executeIceberg(
      client({ rebuild }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--dry-run', '--json'],
      io
    );
    expect(code).toBe(0);
    expect(rebuild).toHaveBeenCalledWith('dp-1', {
      confirm: true,
      backfill_from: 'z/1',
      dry_run: true,
    });
    const receipt = parse(logs);
    expect(receipt).toMatchObject({
      job_id: 'job-1',
      queue_name: 'q-events',
      status: 'dry_run',
      completed: false,
      end_bound: 'evergreen',
      confirm_sent_for_api_gate: true,
      destructive: false,
    });
  });

  it('does not call rebuild when scope or confirm is missing', async () => {
    const rebuild = jest.fn();
    const { io, errors } = capture();
    expect(await executeIceberg(client({ rebuild }), ['rebuild', 'dp-1', '--json'], io)).toBe(1);
    expect(await executeIceberg(client({ rebuild }), ['rebuild', 'dp-1', '--backfill-from', 'all', '--json'], io)).toBe(1);
    expect(await executeIceberg(client({ rebuild }), ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--json'], io)).toBe(1);
    expect(rebuild).not.toHaveBeenCalled();
    expect(errors.map(line => JSON.parse(line).code)).toEqual([
      'scope_required',
      'unsupported_scope',
      'confirm_required',
    ]);
  });

  it('prints the instance refusal text and failed dry-run checks, not only a generic title', async () => {
    const refusal =
      'downstream 400 iceberg_identifier_field_type_invalid {"field":"seq","type":"double"}: Iceberg spec: float and double fields cannot be identifier fields';
    const rebuild = jest.fn(async () => {
      throw Object.assign(new Error('Failed to queue Iceberg rebuild on instance'), {
        details: {
          error: refusal,
          result: {
            validations: [
              { check: 'start_point', ok: true, detail: 'z/1' },
              { check: 'sample_event_key', ok: false, detail: 'iceberg_lx_id_disagrees_with_key' },
            ],
          },
        },
      });
    });
    const { io, errors } = capture();
    const code = await executeIceberg(
      client({ rebuild }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--dry-run'],
      io
    );
    expect(code).toBe(1);
    expect(errors[0]).toContain('iceberg_identifier_field_type_invalid');
    expect(errors[0]).toContain('sample_event_key: iceberg_lx_id_disagrees_with_key');
    expect(errors[0]).not.toContain('start_point');

    const json = capture();
    await executeIceberg(
      client({ rebuild }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--dry-run', '--json'],
      json.io
    );
    const payload = parse(json.errors);
    expect(String(payload.message)).toContain('iceberg_identifier_field_type_invalid');
    expect(payload.validations).toEqual([
      { check: 'sample_event_key', ok: false, detail: 'iceberg_lx_id_disagrees_with_key' },
    ]);
  });

  it('does not repeat details.error the message already carries', async () => {
    const rebuild = jest.fn(async () => {
      throw Object.assign(new Error('Iceberg rebuild refused by the instance: downstream 409 busy'), {
        details: { error: 'downstream 409 busy' },
      });
    });
    const { io, errors } = capture();
    await executeIceberg(
      client({ rebuild }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--dry-run'],
      io
    );
    expect(errors[0].match(/downstream 409 busy/g)).toHaveLength(1);
  });

  it('preserves already_running and endpoint_missing', async () => {
    const running = Object.assign(new Error('rebuild already running'), {
      details: { code: 'already_running', job_id: 'job-live' },
    });
    const missing = Object.assign(new Error('cancel route missing'), {
      details: { code: 'endpoint_missing' },
    });
    const rebuild = jest.fn(async () => {
      throw running;
    });
    const cancel = jest.fn(async () => {
      throw missing;
    });
    const { io, errors } = capture();
    const code = await executeIceberg(
      client({ rebuild, cancel }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--confirm', '--json'],
      io
    );
    expect(code).toBe(1);
    expect(JSON.parse(errors[0])).toMatchObject({ code: 'already_running', job_id: 'job-live' });
    const cancelCode = await executeIceberg(client({ rebuild, cancel }), ['cancel', 'dp-1', '--json'], io);
    expect(cancelCode).toBe(1);
    expect(JSON.parse(errors[1]).code).toBe('endpoint_missing');
    expect(errors[1]).not.toMatch(/cancelled/);
  });

  const lagHealth = (queue_lag: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    data_sync: { queue_lag },
    ...extra,
  });

  it('rebuild --wait exits 0 once the writer checkpoint caught up, whatever the job label says', async () => {
    const rebuild = jest.fn(async () => ({ job_id: 'job-1', status: 'queued' }));
    const health = jest.fn(async () =>
      lagHealth(
        { status: 'caught_up', checkpoint_eid: 'z/9', queue_head_eid: 'z/9', lag_events: 0, reason: '' },
        { rebuild_status: { job_id: 'job-other', status: 'backfilling' } }
      )
    );
    const { io, logs } = capture();
    const code = await executeIceberg(
      client({ rebuild, health }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--confirm', '--wait', '30s', '--json'],
      io,
      { now: () => 0, sleep: async () => undefined }
    );
    expect(code).toBe(0);
    expect(parse(logs)).toMatchObject({ completed: true, status: 'caught_up', checkpoint_eid: 'z/9' });
    expect(JSON.stringify(parse(logs))).not.toContain('job_not_current');
  });

  it('status --wait needs no job id and exits 0 when the checkpoint reaches the head seen at start', async () => {
    let t = 0;
    const reads = [
      { status: 'lag', checkpoint_eid: 'z/1', queue_head_eid: 'z/5', lag_events: null, reason: 'lag_event_count_unavailable' },
      // queue moved on to z/8, writer passed the start-of-wait head z/5
      { status: 'lag', checkpoint_eid: 'z/6', queue_head_eid: 'z/8', lag_events: null, reason: 'lag_event_count_unavailable' },
    ];
    const health = jest.fn(async () => lagHealth(reads.shift() as Record<string, unknown>));
    const { io, logs } = capture();
    const code = await executeIceberg(client({ health }), ['status', 'dp-1', '--wait', '30s', '--json'], io, {
      now: () => t,
      sleep: async () => {
        t += 1000;
      },
    });
    expect(code).toBe(0);
    expect(health).toHaveBeenCalledTimes(2);
    expect(parse(logs)).toMatchObject({ completed: true, checkpoint_eid: 'z/6', target_eid: 'z/5' });
  });

  it('times out non-zero with the last checkpoint when the writer is not moving', async () => {
    let t = 0;
    const health = jest.fn(async () =>
      lagHealth({ status: 'lag', checkpoint_eid: 'z/1', queue_head_eid: 'z/5', lag_events: null, reason: 'lag_event_count_unavailable' })
    );
    const rebuild = jest.fn(async () => ({ job_id: 'job-1', status: 'queued' }));
    const cancel = jest.fn();
    const { io, logs } = capture();
    const code = await executeIceberg(
      client({ rebuild, health, cancel }),
      ['rebuild', 'dp-1', '--backfill-from', 'z/1', '--confirm', '--wait', '10s', '--interval', '5s', '--json'],
      io,
      {
        now: () => t,
        sleep: async ms => {
          t += ms;
        },
      }
    );
    expect(code).toBe(2);
    expect(rebuild).toHaveBeenCalledTimes(1);
    expect(cancel).not.toHaveBeenCalled();
    expect(health).toHaveBeenCalledTimes(3);
    expect(parse(logs)).toMatchObject({
      code: 'wait_timeout',
      checkpoint_eid: 'z/1',
      queue_head_eid: 'z/5',
      completed: false,
    });
  });

  it('errors explicitly, and does not pass, when health has no lag fields', async () => {
    const health = jest.fn(async () => ({ rebuild_status: { status: 'completed', job_id: 'job-1' } }));
    const { io, logs } = capture();
    const code = await executeIceberg(client({ health }), ['status', 'dp-1', '--wait', '30s', '--json'], io, {
      now: () => 0,
      sleep: async () => undefined,
    });
    expect(code).toBe(1);
    expect(parse(logs)).toMatchObject({ code: 'writer_lag_missing', completed: false });
  });

  it('errors explicitly when the writer lag is unknown', async () => {
    const health = jest.fn(async () =>
      lagHealth({ status: 'unknown', reason: 'writer_checkpoint_or_queue_head_missing', checkpoint_eid: null, queue_head_eid: null })
    );
    const { io, logs } = capture();
    const code = await executeIceberg(client({ health }), ['status', 'dp-1', '--wait', '30s', '--json'], io, {
      now: () => 0,
      sleep: async () => undefined,
    });
    expect(code).toBe(1);
    expect(parse(logs)).toMatchObject({ code: 'writer_lag_unknown', completed: false });
    expect(String(parse(logs).message)).toContain('writer_checkpoint_or_queue_head_missing');
  });

  it('keeps event_type in the catalog when physical metadata omits it', async () => {
    const get = jest.fn(async () => ({
      schema: { fields: [{ name: 'event_type' }, { name: 'payload' }] },
    }));
    const health = jest.fn(async () => ({
      assessment: {
        status: 'schema_mismatch',
        needs_rebuild: true,
        metadata_fields: ['payload'],
        total_data_files: 2,
        snapshot_count: 1,
      },
      rebuild_status: { status: 'idle' },
    }));
    const status = jest.fn(async () => ({ iceberg_config: { partition: ['day'] } }));
    const { io, logs } = capture();
    const code = await executeIceberg(client({ get, health, status }), ['schema', 'dp-1', '--json'], io);
    expect(code).toBe(0);
    const body = parse(logs);
    expect(body.catalog).toEqual({ fields: [{ name: 'event_type' }, { name: 'payload' }] });
    expect(body.physical).toMatchObject({ metadata_fields: ['payload'], configured_partition: ['day'] });
    expect(body.materialization).toMatchObject({ status: 'schema_mismatch' });
    expect(body.inspection).toBe('ok');
    expect(status).toHaveBeenCalledWith('dp-1');
  });

  it('reports managed_s3_tables inspection as unknown and empty_ok separately', async () => {
    const { io, logs } = capture();
    const unknown = await executeIceberg(
      client({
        get: jest.fn(async () => ({ schema: { fields: [] } })),
        health: jest.fn(async () => ({ assessment: { status: 'managed_s3_tables' } })),
        status: jest.fn(async () => ({})),
      }),
      ['schema', 'dp-1', '--json'],
      io
    );
    expect(unknown).toBe(0);
    expect(parse(logs).inspection).toBe('unknown');

    const empty = await executeIceberg(
      client({
        get: jest.fn(async () => ({ schema: { fields: [] } })),
        health: jest.fn(async () => ({ assessment: { status: 'empty_ok', metadata_fields: [] } })),
        status: jest.fn(async () => ({})),
      }),
      ['schema', 'dp-2', '--json'],
      io
    );
    expect(empty).toBe(0);
    expect(JSON.parse(logs[1]).inspection).toBe('empty_ok');
  });

  it('does not invent an enable partition and omits history when no window is passed', async () => {
    const enable = jest.fn(async () => ({ iceberg_enabled: true }));
    const { io, errors, logs } = capture();
    expect(await executeIceberg(client({ enable }), ['enable', 'dp-1', '--json'], io)).toBe(1);
    expect(JSON.parse(errors[0]).code).toBe('config_required');
    expect(enable).not.toHaveBeenCalled();
    const code = await executeIceberg(
      client({ enable }),
      ['enable', 'dp-1', '--config', '{"partition_spec":[]}', '--json'],
      io
    );
    expect(code).toBe(0);
    expect(enable).toHaveBeenCalledWith('dp-1', { iceberg_config: { partition_spec: [] } });
    expect(parse([logs[0]]).iceberg_enabled).toBe(true);
  });

  it('sets the instance header override before rebuild', async () => {
    const rebuild = jest.fn(async () => ({ job_id: 'job-1', status: 'queued' }));
    const api = client({ instance_id: 'attached', rebuild });
    const { io } = capture();
    await executeIceberg(
      api,
      ['rebuild', 'dp-1', '--instance', 'instance-override', '--backfill-from', 'z/1', '--confirm'],
      io
    );
    expect(api.instance_id).toBe('instance-override');
  });
});

describe('executeIceberg history and trace', () => {
  it('history with no mode prints health.history', async () => {
    const history = { enabled: true, status: 'ok', max_eid: 'z/9' };
    const { io, logs } = capture();
    const code = await executeIceberg(
      client({ health: jest.fn(async () => ({ history })) }),
      ['history', 'dp-1', '--json'],
      io
    );
    expect(code).toBe(0);
    expect(parse(logs)).toEqual(history);
  });

  it('history on calls set_history(true)', async () => {
    const set_history = jest.fn(async () => ({ data_product_id: 'dp-1', history_enabled: true }));
    const { io, logs } = capture();
    expect(await executeIceberg(client({ set_history }), ['history', 'dp-1', 'on', '--json'], io)).toBe(0);
    expect(set_history).toHaveBeenCalledWith('dp-1', true, { confirm: false });
    expect(parse(logs)).toEqual({ data_product_id: 'dp-1', history_enabled: true });
  });

  it('history off needs --confirm and never calls set_history without it', async () => {
    const set_history = jest.fn(async () => ({ data_product_id: 'dp-1', history_enabled: false }));
    const { io, errors } = capture();
    expect(await executeIceberg(client({ set_history }), ['history', 'dp-1', 'off', '--json'], io)).toBe(1);
    expect(set_history).not.toHaveBeenCalled();
    expect(JSON.parse(errors[0]).code).toBe('confirm_required');
    expect(
      await executeIceberg(client({ set_history }), ['history', 'dp-1', 'off', '--confirm', '--json'], io)
    ).toBe(0);
    expect(set_history).toHaveBeenCalledWith('dp-1', false, { confirm: true });
  });

  it('history rejects an unknown mode', async () => {
    const set_history = jest.fn();
    const { io, errors } = capture();
    expect(await executeIceberg(client({ set_history }), ['history', 'dp-1', 'yes', '--json'], io)).toBe(1);
    expect(set_history).not.toHaveBeenCalled();
    expect(JSON.parse(errors[0]).code).toBe('usage');
  });

  it('trace passes eid and bounds', async () => {
    const result = { data_product_id: 'dp-1', eid: 'z/1', steps: [], stops: [] };
    const trace = jest.fn(async () => result);
    const { io, logs } = capture();
    expect(
      await executeIceberg(client({ trace }), ['trace', 'dp-1', '--eid', 'z/1', '--max-hops', '3', '--json'], io)
    ).toBe(0);
    expect(trace).toHaveBeenCalledWith('dp-1', 'z/1', { max_hops: 3 });
    expect(parse(logs)).toEqual(result);
  });

  it('trace requires --eid and integer bounds in range', async () => {
    const trace = jest.fn();
    const { io, errors } = capture();
    expect(await executeIceberg(client({ trace }), ['trace', 'dp-1', '--json'], io)).toBe(1);
    expect(
      await executeIceberg(client({ trace }), ['trace', 'dp-1', '--eid', 'z/1', '--max-rows', '500', '--json'], io)
    ).toBe(1);
    expect(
      await executeIceberg(client({ trace }), ['trace', 'dp-1', '--eid', 'z/1', '--max-hops', '--json'], io)
    ).toBe(1);
    expect(trace).not.toHaveBeenCalled();
    expect(errors.map(line => JSON.parse(line).code)).toEqual([
      'eid_required',
      'invalid_bound',
      'invalid_bound',
    ]);
  });
});

describe('executeIceberg indexes', () => {
  it('with no flags prints the stored index settings', async () => {
    const get = jest.fn(async () => ({
      metadata: { storage_indexing_preferences: { bloom_filter_columns: ['id'], history_enabled: true } },
    }));
    const { io, logs } = capture();
    expect(await executeIceberg(client({ get }), ['indexes', 'dp-1', '--json'], io)).toBe(0);
    expect(parse(logs)).toEqual({
      data_product_id: 'dp-1',
      analytics_indexes_enabled: false,
      bloom_filter_columns: ['id'],
      row_embeddings: null,
      history_enabled: true,
    });
  });

  it('sends only the flags given', async () => {
    const set_indexes = jest.fn(async (id: string, p: object) => ({ data_product_id: id, ...p }));
    const { io } = capture();
    await executeIceberg(client({ set_indexes }), ['indexes', 'dp-1', '--analytics', 'on', '--bloom', 'a, b', '--json'], io);
    await executeIceberg(client({ set_indexes }), ['indexes', 'dp-1', '--bloom', 'none', '--embeddings-off', '--json'], io);
    await executeIceberg(
      client({ set_indexes }),
      ['indexes', 'dp-1', '--embeddings-fields', 'title,body', '--embeddings-dimensions', '512', '--json'],
      io
    );
    expect(set_indexes.mock.calls).toEqual([
      ['dp-1', { analytics_indexes_enabled: true, bloom_filter_columns: ['a', 'b'] }],
      ['dp-1', { bloom_filter_columns: [], row_embeddings: null }],
      ['dp-1', { row_embeddings: { fields: ['title', 'body'], dimensions: 512 } }],
    ]);
  });

  it('rejects bad flag values without calling set_indexes', async () => {
    const set_indexes = jest.fn();
    const { io, errors } = capture();
    for (const extra of [
      ['--analytics', 'yes'],
      ['--bloom'],
      ['--embeddings-fields', 'a', '--embeddings-mode', 'fast'],
      ['--embeddings-fields', 'a', '--embeddings-off'],
    ]) {
      expect(await executeIceberg(client({ set_indexes }), ['indexes', 'dp-1', ...extra, '--json'], io)).toBe(1);
    }
    expect(set_indexes).not.toHaveBeenCalled();
    expect(errors.map(line => JSON.parse(line).code)).toEqual([
      'invalid_analytics',
      'invalid_bloom',
      'invalid_embeddings',
      'usage',
    ]);
  });
});

describe('executeExport', () => {
  it('does not fetch without an instance or an explicit start', async () => {
    const export_events = jest.fn();
    const { io, errors } = capture();
    const bare = client({ instance_id: null, export_events });
    expect(await executeExport(bare, ['dp-1', '--start', 'z/1', '--json'], io)).toBe(1);
    expect(await executeExport(client({ export_events }), ['dp-1', '--json'], io)).toBe(1);
    expect(export_events).not.toHaveBeenCalled();
    expect(errors.map(line => JSON.parse(line).code)).toEqual(['instance_required', 'start_required']);
  });

  it('prints the read-only export result', async () => {
    const export_events = jest.fn(async () => ({
      events: [{ eid: 'z/1' }],
      truncated: false,
      checkpoint_committed: false,
      read_only: true,
    }));
    const { io, logs } = capture();
    const code = await executeExport(
      client({ export_events }),
      ['dp-1', '--start', 'z/1', '--limit', '10', '--json'],
      io
    );
    expect(code).toBe(0);
    expect(export_events).toHaveBeenCalledWith('dp-1', {
      start: 'z/1',
      end: undefined,
      from_beginning: false,
      limit: 10,
      max_pages: undefined,
    });
    expect(parse(logs).checkpoint_committed).toBe(false);
  });
});

describe('governance commands', () => {
  it('updates a contract schema binding', async () => {
    const updateContract = jest.fn(async () => ({ contract_id: 'c-1', schema_version_id: 'sv-1' }));
    const { io, logs } = capture();
    const code = await executeContractUpdate(
      client({ updateContract }),
      ['c-1', '--schema-version-id', 'sv-1', '--json'],
      io
    );
    expect(code).toBe(0);
    expect(updateContract).toHaveBeenCalledWith('c-1', { schema_version_id: 'sv-1' });
    expect(parse(logs).schema_version_id).toBe('sv-1');
  });

  it('reads primary entity without writing a key', async () => {
    const get = jest.fn(async () => ({ schema: { entities: [{ name: 'event', natural_key: [] }] } }));
    const { io, logs } = capture();
    const code = await executePrimaryEntity(client({ get }), 'dp-1', io, true);
    expect(code).toBe(0);
    expect(parse(logs)).toMatchObject({ writable: false, entities: [{ name: 'event', natural_key: [] }] });
  });

  it('surfaces a quality rule missing from the list', async () => {
    const qualityGet = jest.fn(async () => {
      const err = new Error('not in list');
      (err as { code?: string }).code = 'not_in_list';
      throw err;
    });
    const { io, errors } = capture();
    const code = await executeQualityRules(client({ qualityGet }), ['get', 'rule-1', '--json'], io);
    expect(code).toBe(1);
    expect(JSON.parse(errors[0]).code).toBe('not_in_list');
  });
});

describe('suggestion commands', () => {
  it('quality-rules suggest / suggestions / accept with overrides', async () => {
    const request = jest.fn(async () => ({ requested: true }));
    const get = jest.fn(async () => ({ run_id: 'run-1' }));
    const decide = jest.fn(async () => ({ action: 'accept' }));
    const c = client({ qualitySuggestions: { request, get, decide } });

    expect(await executeQualityRules(c, ['suggest', 'dp-1', '--json'], capture().io)).toBe(0);
    expect(request).toHaveBeenCalledWith('dp-1');
    expect(await executeQualityRules(c, ['suggestions', 'dp-1', '--json'], capture().io)).toBe(0);
    expect(get).toHaveBeenCalledWith('dp-1');

    const dir = await import('node:fs/promises').then(fs => fs.mkdtemp('/tmp/qr-'));
    const file = `${dir}/o.json`;
    await import('node:fs/promises').then(fs => fs.writeFile(file, '{"threshold":99}'));
    const code = await executeQualityRules(
      c,
      ['accept', 'dp-1', '--run-id', 'run-1', '--key', 'email_completeness', '--file', file, '--json'],
      capture().io
    );
    expect(code).toBe(0);
    expect(decide).toHaveBeenCalledWith('dp-1', {
      run_id: 'run-1',
      suggestion_key: 'email_completeness',
      action: 'accept',
      overrides: { threshold: 99 },
    });
  });

  it('quality-rules dismiss needs --run-id and --key, and refuses overrides', async () => {
    const decide = jest.fn();
    const c = client({ qualitySuggestions: { decide } });
    const missing = capture();
    expect(await executeQualityRules(c, ['dismiss', 'dp-1', '--json'], missing.io)).toBe(1);
    expect(JSON.parse(missing.errors[0]).code).toBe('usage');
    const withFile = capture();
    expect(
      await executeQualityRules(
        c,
        ['dismiss', 'dp-1', '--run-id', 'r', '--key', 'k', '--file', 'x.json', '--json'],
        withFile.io
      )
    ).toBe(1);
    expect(decide).not.toHaveBeenCalled();
  });

  it('delivery suggest / suggestions / accept a method', async () => {
    const request = jest.fn(async () => ({ requested: true }));
    const get = jest.fn(async () => ({ suggestions: [] }));
    const decide = jest.fn(async () => ({ published_access_methods: ['event_stream', 'sql'] }));
    const c = client({ consumptionSuggestions: { request, get, decide } });
    expect(await executeDeliverySuggestions(c, ['suggest', 'dp-1', '--json'], capture().io)).toBe(0);
    expect(await executeDeliverySuggestions(c, ['suggestions', 'dp-1', '--json'], capture().io)).toBe(0);
    const out = capture();
    expect(
      await executeDeliverySuggestions(
        c,
        ['accept', 'dp-1', '--run-id', 'run-1', '--method', 'sql', '--json'],
        out.io
      )
    ).toBe(0);
    expect(decide).toHaveBeenCalledWith('dp-1', {
      run_id: 'run-1',
      suggestion_key: 'sql',
      action: 'accept',
    });
    expect(parse(out.logs)).toMatchObject({ published_access_methods: ['event_stream', 'sql'] });
    expect(request).toHaveBeenCalledWith('dp-1');
    expect(get).toHaveBeenCalledWith('dp-1');
  });

  it('delivery accept rejects an unknown method', async () => {
    const decide = jest.fn();
    const out = capture();
    const code = await executeDeliverySuggestions(
      client({ consumptionSuggestions: { decide } }),
      ['accept', 'dp-1', '--run-id', 'r', '--method', 'event_stream', '--json'],
      out.io
    );
    expect(code).toBe(1);
    expect(JSON.parse(out.errors[0]).code).toBe('invalid_method');
    expect(decide).not.toHaveBeenCalled();
  });
});
