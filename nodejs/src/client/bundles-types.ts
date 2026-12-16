/**
 * Semantic bundle import/export types.
 * REST: POST /semantic-layer/bundles/import
 *       GET  /semantic-layer/bundles/export
 *
 * The portable document is the ADR 0008 envelope. Each artifact is
 * `{ envelope, artifactType, payload }`. `organization_id` is required on the
 * bundle and on each envelope. Flat `artifact_id` / `artifact_type` fields are
 * not part of this document.
 */

export const SEMANTIC_BUNDLE_ARTIFACT_TYPES = [
  'canonical_schema',
  'canonical_shape',
  'lexicon_entry',
  'thesaurus_entry',
  'concept_scheme',
  'ontology_concept',
  'ontology_relationship',
  'metric_definition',
  'classification_policy',
  'source_schema',
  'canonical_mapping',
  'semantic_attachment',
] as const;

export type SemanticBundleArtifactType = (typeof SEMANTIC_BUNDLE_ARTIFACT_TYPES)[number];

const ARTIFACT_TYPE_SET: ReadonlySet<string> = new Set(SEMANTIC_BUNDLE_ARTIFACT_TYPES);

const UUID_PATTERN =
  /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000)$/;

export interface SemanticArtifactEnvelope {
  artifact_id: string;
  organization_id: string;
  version?: string;
  created_at?: string;
  updated_at?: string;
  published_at?: string;
  created_by?: string;
}

export interface SemanticBundleArtifact {
  envelope: SemanticArtifactEnvelope;
  artifactType: SemanticBundleArtifactType;
  payload: Record<string, unknown>;
}

export interface SemanticBundleProvenance {
  origin: 'agent' | 'import' | 'induction' | 'person';
  origin_source?: string;
  origin_ref?: string;
  exported_by?: string;
  source_format?: string;
  preset?: string;
}

export interface SemanticBundle {
  bundle_version: '1.0.0';
  organization_id: string;
  domain_id?: string;
  label?: string;
  exported_at?: string;
  meaning_status?: 'published';
  provenance?: SemanticBundleProvenance;
  artifacts: SemanticBundleArtifact[];
}

export interface SemanticBundleExportCompleteness {
  page_size: number;
  truncated: boolean;
  artifact_counts: Record<string, number>;
  limits_hit: string[];
}

/** Export response: the portable bundle plus optional archive metadata. */
export interface ExportedSemanticBundle extends SemanticBundle {
  completeness?: SemanticBundleExportCompleteness;
  s3_archive?: { bucket: string; key: string; s3_uri: string };
}

export interface ImportSemanticBundleInput {
  bundle: SemanticBundle;
  dry_run?: boolean;
  /** stage (default) = save package + approval; deploy = legacy immediate apply */
  activation?: 'stage' | 'deploy';
  package_id?: string;
  package_label?: string;
}

export interface SemanticBundleImportError {
  artifact_id: string;
  artifact_type: string;
  message: string;
}

export interface SemanticBundleImportApplied {
  artifact_id: string;
  artifact_type: string;
  action: 'created' | 'updated';
}

export interface SemanticBundleLossReportEntry {
  artifact_id: string;
  artifact_type: string;
  path: string;
  reason: string;
}

/**
 * Import result. Always HTTP 200 with applied / skipped / loss_report.
 * partial is set when skipped_count > 0 or loss_report is non-empty.
 */
export interface SemanticBundleImportResult {
  dry_run: boolean;
  activation?: 'stage' | 'deploy';
  applied_count: number;
  skipped_count: number;
  errors: SemanticBundleImportError[];
  applied: SemanticBundleImportApplied[];
  /** Constructs that could not be represented (SHACL/OWL residuals). */
  loss_report?: SemanticBundleLossReportEntry[];
  /** Staged package when activation=stage */
  package?: {
    package_id: string;
    revision: number;
    content_hash: string;
    approval_request_id?: string;
    status: string;
  };
  plan?: Record<string, unknown>;
  /** True when skips or loss_report entries are present. */
  partial?: boolean;
  status_code?: number;
}

export interface ExportSemanticBundleQuery {
  domain_id?: string;
  include_thesaurus?: boolean;
  include_glossary?: boolean;
  include_entities?: boolean;
  include_shapes?: boolean;
  include_ontology?: boolean;
  include_mappings?: boolean;
  include_metrics?: boolean;
  include_policies?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function requireUuid(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new Error(`${path} expected string`);
  }
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`${path} expected uuid`);
  }
  return value;
}

/**
 * Reject a bundle that is not the ADR 0008 envelope.
 * Does not rewrite flat `artifact_id` / `artifact_type` fields into an envelope.
 */
export function assertSemanticBundle(bundle: unknown): asserts bundle is SemanticBundle {
  if (!isRecord(bundle)) {
    throw new Error('bundle expected object');
  }
  if (bundle.bundle_version !== '1.0.0') {
    throw new Error('bundle.bundle_version expected "1.0.0"');
  }
  requireUuid(bundle.organization_id, 'bundle.organization_id');
  if (bundle.domain_id !== undefined) {
    requireUuid(bundle.domain_id, 'bundle.domain_id');
  }
  if (bundle.meaning_status !== undefined && bundle.meaning_status !== 'published') {
    throw new Error('bundle.meaning_status invalid option');
  }
  if (bundle.provenance !== undefined) {
    if (!isRecord(bundle.provenance)) {
      throw new Error('bundle.provenance expected object');
    }
    const origin = bundle.provenance.origin;
    if (origin !== 'agent' && origin !== 'import' && origin !== 'induction' && origin !== 'person') {
      throw new Error('bundle.provenance.origin invalid option');
    }
  }
  if (!Array.isArray(bundle.artifacts) || bundle.artifacts.length === 0) {
    throw new Error('bundle.artifacts expected non-empty array');
  }
  bundle.artifacts.forEach((artifact, index) => {
    const prefix = `bundle.artifacts[${index}]`;
    if (!isRecord(artifact)) {
      throw new Error(`${prefix} expected object`);
    }
    if (!isRecord(artifact.envelope)) {
      throw new Error(`${prefix}.envelope expected object`);
    }
    if (typeof artifact.envelope.artifact_id !== 'string' || artifact.envelope.artifact_id.length === 0) {
      throw new Error(`${prefix}.envelope.artifact_id expected string`);
    }
    requireUuid(artifact.envelope.organization_id, `${prefix}.envelope.organization_id`);
    if (
      artifact.envelope.version !== undefined &&
      (typeof artifact.envelope.version !== 'string' || artifact.envelope.version.length === 0)
    ) {
      throw new Error(`${prefix}.envelope.version expected string`);
    }
    if (typeof artifact.artifactType !== 'string' || !ARTIFACT_TYPE_SET.has(artifact.artifactType)) {
      throw new Error(`${prefix}.artifactType invalid option`);
    }
    if (!isRecord(artifact.payload)) {
      throw new Error(`${prefix}.payload expected object`);
    }
  });
}

/** Portable bundle from an export response. Drops completeness and s3_archive. */
export function semanticBundleFromExport(exported: ExportedSemanticBundle): SemanticBundle {
  const bundle: SemanticBundle = {
    bundle_version: exported.bundle_version,
    organization_id: exported.organization_id,
    artifacts: exported.artifacts,
  };
  if (exported.domain_id !== undefined) bundle.domain_id = exported.domain_id;
  if (exported.label !== undefined) bundle.label = exported.label;
  if (exported.exported_at !== undefined) bundle.exported_at = exported.exported_at;
  if (exported.meaning_status !== undefined) bundle.meaning_status = exported.meaning_status;
  if (exported.provenance !== undefined) bundle.provenance = exported.provenance;
  assertSemanticBundle(bundle);
  return bundle;
}

/** Read a GET /bundles/export body. Throws when the portable bundle is absent or flat. */
export function readExportedSemanticBundle(value: unknown): ExportedSemanticBundle {
  assertSemanticBundle(value);
  const bundle = semanticBundleFromExport(value as ExportedSemanticBundle);
  const exported: ExportedSemanticBundle = { ...bundle };
  if (!isRecord(value)) {
    throw new Error('bundle expected object');
  }
  if (value.completeness !== undefined) {
    if (!isRecord(value.completeness)) {
      throw new Error('completeness expected object');
    }
    exported.completeness = value.completeness as unknown as SemanticBundleExportCompleteness;
  }
  if (value.s3_archive !== undefined) {
    if (!isRecord(value.s3_archive)) {
      throw new Error('s3_archive expected object');
    }
    const archive = value.s3_archive;
    if (
      typeof archive.bucket !== 'string' ||
      typeof archive.key !== 'string' ||
      typeof archive.s3_uri !== 'string'
    ) {
      throw new Error('s3_archive expected bucket, key, and s3_uri strings');
    }
    exported.s3_archive = {
      bucket: archive.bucket,
      key: archive.key,
      s3_uri: archive.s3_uri,
    };
  }
  return exported;
}
