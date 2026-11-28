// Genera client/src/fields.ts a partir de los esquemas zod de
// server/src/actions.ts: los atributos de input (name, required,
// minLength, maxLength, type, min, max, step) que App.tsx esparce en
// sus <input>. Es el equivalente local de la macro `actionFields` de
// Muse. Se corre en el build (client/build.mjs) y a mano con:
//   bun ./scripts/gen-fields.ts

import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Actions } from "../server/src/actions";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// --- Introspección de esquemas zod v4 (puerto de field-props del SDK) ---

type AnySchema = {
  _zod?: {
    def?: Record<string, unknown>;
    bag?: Record<string, unknown>;
  };
};

const WRAPPERS = new Set([
  "optional",
  "nullable",
  "default",
  "prefault",
  "readonly",
  "catch",
]);
const INTEGER_FORMATS = new Set([
  "safeint",
  "int32",
  "uint32",
  "int64",
  "uint64",
]);

function describeRequest(schema: AnySchema): Record<string, unknown> {
  if (schema?._zod?.def?.type !== "object") return {};
  return describe(schema, "", new Set());
}

function describe(
  start: AnySchema,
  name: string,
  active: Set<object>,
  parentOptional = false,
): unknown {
  const { node, optional } = tightest(start, active);
  if (node === undefined) return {};
  if (parentOptional) return scalar(node, name, true);
  if (optional) return scalar(node, name, true);
  const def = node._zod?.def ?? {};
  const type = def.type as string | undefined;
  if (type === "object") {
    const shape = def.shape as Record<string, AnySchema> | undefined;
    if (shape === undefined || typeof shape !== "object") return {};
    const fields: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(shape)) {
      fields[key] = describe(child, key, new Set(active));
    }
    return fields;
  }
  if (type === "array") {
    const element = def.element as AnySchema;
    const elementDef = element?._zod?.def ?? {};
    if (elementDef.type === "object") {
      // Array de objetos: los atributos son los del elemento
      // (p. ej. FIELDS.updateBranchSettings.hours.open).
      return describe(element, name, active);
    }
    return describe(element, name, active, true);
  }
  if (type === "union") {
    return describe((def.options as AnySchema[])[0], name, active, true);
  }
  if (type === "intersection") {
    return describe(
      ((def.left as AnySchema) ?? (def.right as AnySchema)) as AnySchema,
      name,
      active,
      true,
    );
  }
  return scalar(node, name, false);
}

function scalar(
  node: AnySchema,
  name: string,
  optional: boolean,
): Record<string, unknown> {
  const def = node._zod?.def ?? {};
  const type = def.type as string | undefined;
  const result: Record<string, unknown> = {};
  if (typeof name === "string" && name !== "") result.name = name;
  if (!optional) result.required = true;
  const checks = (def.checks as Array<Record<string, unknown>> | undefined) ?? [];
  const format = def.format as string | undefined;
  if (type === "string") {
    const value = def.bag?.pattern as RegExp | undefined;
    if (value !== undefined && value instanceof RegExp) {
      result.pattern = value.source;
    }
    if (format === "email") {
      result.type = "email";
    } else if (format === "url") {
      result.type = "url";
    } else if (format === "date") {
      result.type = "date";
    } else if (format === "time") {
      result.type = "time";
    } else if (format === "datetime") {
      result.type = "datetime-local";
    }
    for (const check of checks) {
      if (check._zod?.def?.type === "min_length") {
        result.minLength = check._zod?.def?.minimum as number;
      } else if (check._zod?.def?.type === "max_length") {
        result.maxLength = check._zod?.def?.maximum as number;
      }
    }
    if (result.minLength === undefined) {
      const minimum = def.minimum as number | undefined;
      if (typeof minimum === "number") result.minLength = minimum;
    }
    if (result.maxLength === undefined) {
      const maximum = def.maximum as number | undefined;
      if (typeof maximum === "number") result.maxLength = maximum;
    }
    if (result.minLength === 1 && result.required !== true) {
      result.required = true;
    }
  } else if (type === "number" || type === "int") {
    result.type = "number";
    result.step = "any";
    if (
      type === "int" ||
      (typeof format === "string" && INTEGER_FORMATS.has(format))
    ) {
      result.step = 1;
    }
    for (const check of checks) {
      const checkType = check._zod?.def?.type as string | undefined;
      const checkValue = check._zod?.def?.value as number | undefined;
      const checkMin = check._zod?.def?.minimum as number | undefined;
      const checkMax = check._zod?.def?.maximum as number | undefined;
      if (checkType === "greater_than" && typeof checkValue === "number") {
        result.min = checkValue + 1;
      } else if (checkType === "less_than" && typeof checkValue === "number") {
        result.max = checkValue - 1;
      } else if (
        checkType === "multiple_of" &&
        typeof checkValue === "number"
      ) {
        result.step = checkValue;
      } else if (checkType === "minimum" && typeof checkMin === "number") {
        result.min = checkMin;
      } else if (checkType === "maximum" && typeof checkMax === "number") {
        result.max = checkMax;
      } else if (checkType === "number_format") {
        result.step = 1;
      }
    }
    if (result.min === undefined) {
      const minimum = def.minimum as number | undefined;
      if (typeof minimum === "number") result.min = minimum;
    }
    if (result.max === undefined) {
      const maximum = def.maximum as number | undefined;
      if (typeof maximum === "number") result.max = maximum;
    }
  } else if (type === "boolean") {
    result.type = "checkbox";
  }
  return result;
}

function tightest(
  schema: AnySchema,
  active: Set<object>,
): { node?: AnySchema; optional: boolean } {
  if (schema === null || typeof schema !== "object") {
    return { node: undefined, optional: false };
  }
  if (active.has(schema)) return { node: undefined, optional: false };
  const next = new Set(active);
  next.add(schema);
  const type = schema._zod?.def?.type as string | undefined;
  if (type === undefined) return { node: schema, optional: false };
  if (!WRAPPERS.has(type)) return { node: schema, optional: false };
  const inner = schema._zod?.def?.innerType as AnySchema | undefined;
  const wrapped = tightest(inner as AnySchema, next);
  if (wrapped.node === undefined) return { node: undefined, optional: false };
  return { node: wrapped.node, optional: wrapped.optional || true };
}

// --- Generación ---

const fields: Record<string, unknown> = {};
for (const [action, definition] of Object.entries(Actions)) {
  fields[action] = describeRequest(
    definition.request as unknown as AnySchema,
  );
}

const out = `// Generado por scripts/gen-fields.ts — no editar a mano.
// Atributos de input derivados de los esquemas zod de server/src/actions.ts.
export const FIELDS = ${JSON.stringify(fields, null, 2)} as const;
`;

await writeFile(join(ROOT, "client", "src", "fields.ts"), out);
console.log(
  `fields.ts generado: ${Object.keys(fields).length} acciones.`,
);
