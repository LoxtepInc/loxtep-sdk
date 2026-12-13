import { EntityType, validateEntity } from './index.js';

const base = {
  transformation_id: '11111111-1111-4111-8111-111111111111',
  organization_id: '22222222-2222-4222-8222-222222222222',
  project_id: '33333333-3333-4333-8333-333333333333',
  workflow_id: '44444444-4444-4444-8444-444444444444',
  name: 'Event writer test',
  transform_type: 'custom',
  operation_config: {},
  created_at: '2026-12-14T00:00:00.000Z',
  updated_at: '2026-12-14T00:00:00.000Z',
};

const withWriter = (event_writer: unknown) =>
  validateEntity(EntityType.TRANSFORMATION, { ...base, runtime_settings: { event_writer } });

describe('transformation runtime_settings.event_writer', () => {
  it('accepts positive integer flush_ms, chunk_bytes and sections_per_file', () => {
    const result = withWriter({ flush_ms: 1000, chunk_bytes: 1048576, sections_per_file: 4 });
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('accepts the minimum value 1 and keeps transport_mode', () => {
    expect(withWriter({ transport_mode: 'fast', flush_ms: 1, chunk_bytes: 1, sections_per_file: 1 }).valid).toBe(true);
  });

  it('accepts omitted fields', () => {
    expect(withWriter({}).valid).toBe(true);
    expect(withWriter({ transport_mode: 'volume' }).valid).toBe(true);
    expect(validateEntity(EntityType.TRANSFORMATION, base).valid).toBe(true);
  });

  it.each(['flush_ms', 'chunk_bytes', 'sections_per_file'])('rejects 0, negatives, non-integers for %s', field => {
    for (const bad of [0, -1, 1.5, '10']) {
      expect(withWriter({ [field]: bad }).valid).toBe(false);
    }
  });

  it('rejects unknown keys', () => {
    expect(withWriter({ flush_ms: 10, bogus: 1 }).valid).toBe(false);
  });
});
