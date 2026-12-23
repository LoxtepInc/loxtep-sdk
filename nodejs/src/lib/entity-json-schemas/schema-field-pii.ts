/**
 * Workspace Shape field sensitivity.
 *
 * Mirrors platform `readWorkspaceFieldPii` (LoxtepInc/loxtep#6337).
 * `pii_type` names a category and does not select or constrain the tier.
 * Packaging keeps the workspace JSON as written. This reader is the lint check
 * and the publication meaning: a tier with neither flag is PII.
 */

export const WORKSPACE_PII_CLASSIFICATIONS = [
  "public",
  "internal",
  "confidential",
  "restricted",
  "highly_restricted",
] as const;

export type WorkspacePiiClassification =
  (typeof WORKSPACE_PII_CLASSIFICATIONS)[number];

const WORKSPACE_PII_CLASSIFICATION_SET: ReadonlySet<string> = new Set(
  WORKSPACE_PII_CLASSIFICATIONS,
);

export interface WorkspaceFieldPii {
  pii_tagged: boolean;
  pii_classification?: WorkspacePiiClassification;
}

function flagPresent(
  row: Record<string, unknown>,
  key: "is_pii" | "pii_tagged",
): boolean {
  return (
    Object.prototype.hasOwnProperty.call(row, key) &&
    row[key] !== undefined &&
    row[key] !== null
  );
}

/**
 * Submitted PII is `is_pii`. The stored field flag is `pii_tagged`.
 * When both are present they must say the same thing.
 */
function submittedPiiTagged(
  row: Record<string, unknown>,
  name: string,
): boolean {
  const hasIsPii = Object.prototype.hasOwnProperty.call(row, "is_pii");
  const hasPiiTagged = Object.prototype.hasOwnProperty.call(row, "pii_tagged");
  if (
    hasIsPii &&
    hasPiiTagged &&
    Boolean(row.is_pii) !== Boolean(row.pii_tagged)
  ) {
    throw new Error(`is_pii and pii_tagged disagree on field ${name}`);
  }
  if (hasIsPii) return Boolean(row.is_pii);
  return Boolean(row.pii_tagged);
}

/**
 * Read `pii_tagged` and an explicit `pii_classification` from a workspace field.
 * Missing, null, and a blank string omit the tier. An unknown tier is rejected.
 * A tier on a field with `is_pii: false` or `pii_tagged: false` is rejected.
 * When neither flag is present, a tier marks the field as PII.
 */
export function readWorkspaceFieldPii(
  row: Record<string, unknown>,
  name: string,
): WorkspaceFieldPii {
  const tagged = submittedPiiTagged(row, name);
  if (!Object.prototype.hasOwnProperty.call(row, "pii_classification")) {
    return { pii_tagged: tagged };
  }
  const raw = row.pii_classification;
  if (raw === undefined || raw === null) {
    return { pii_tagged: tagged };
  }
  if (
    typeof raw !== "string" ||
    (raw.trim() !== "" && !WORKSPACE_PII_CLASSIFICATION_SET.has(raw))
  ) {
    throw new Error(
      `unknown pii_classification ${JSON.stringify(raw)} on field ${name}`,
    );
  }
  if (raw.trim() === "") {
    return { pii_tagged: tagged };
  }
  const explicitlyNotPii =
    (flagPresent(row, "is_pii") && !Boolean(row.is_pii)) ||
    (flagPresent(row, "pii_tagged") && !Boolean(row.pii_tagged));
  if (explicitlyNotPii) {
    throw new Error(
      `pii_classification cannot be set when is_pii is false on field ${name}`,
    );
  }
  return {
    pii_tagged: true,
    pii_classification: raw as WorkspacePiiClassification,
  };
}

export interface SchemaPiiPreparation {
  entity: unknown;
  errors: Array<{ path: string; message: string }>;
}

function fieldName(field: Record<string, unknown>): string {
  return typeof field.name === "string" && field.name.trim() !== ""
    ? field.name
    : "field";
}

/**
 * Clone a Shape entity for Ajv. Blank tiers become null (omitted). `pii_tagged`
 * is the publication alias and is not a schema property. Contradictory or
 * unknown tiers are reported here and removed from the clone so Ajv does not
 * repeat them with a draft-07 message. The caller's object is not changed.
 */
export function prepareSchemaEntityForValidation(
  entity: unknown,
): SchemaPiiPreparation {
  if (!entity || typeof entity !== "object" || Array.isArray(entity)) {
    return { entity, errors: [] };
  }
  const copy = structuredClone(entity) as Record<string, unknown>;
  const errors: Array<{ path: string; message: string }> = [];
  walkFields(copy.fields, "/fields", errors);
  return { entity: copy, errors };
}

function walkFields(
  fields: unknown,
  pathPrefix: string,
  errors: Array<{ path: string; message: string }>,
): void {
  if (!Array.isArray(fields)) return;
  fields.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return;
    const field = item as Record<string, unknown>;
    const path = `${pathPrefix}/${index}`;
    applyFieldPii(field, path, errors);
    walkFields(field.fields, `${path}/fields`, errors);
  });
}

function applyFieldPii(
  field: Record<string, unknown>,
  path: string,
  errors: Array<{ path: string; message: string }>,
): void {
  try {
    readWorkspaceFieldPii(field, fieldName(field));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const hasTier = Object.prototype.hasOwnProperty.call(
      field,
      "pii_classification",
    );
    errors.push({
      path: hasTier ? `${path}/pii_classification` : `${path}/is_pii`,
      message,
    });
    if (hasTier) {
      const raw = field.pii_classification;
      const omitted =
        raw === null ||
        raw === undefined ||
        (typeof raw === "string" && raw.trim() === "");
      if (!omitted) field.pii_classification = null;
    }
  }
  if (
    typeof field.pii_classification === "string" &&
    field.pii_classification.trim() === ""
  ) {
    field.pii_classification = null;
  }
  delete field.pii_tagged;
}
