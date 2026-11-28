// Sustituto local del SDK de Muse (@hatch/space-sdk) para correr la
// app fuera de Muse: defineAction, contratos privilegiados y el contexto
// (Ctx) que reciben los handlers. La semántica es la misma que tenía el
// runtime de Muse, para que server/src/actions.ts y privileged.ts no
// cambien más que sus imports:
//
// - defineAction valida la petición con zod y la respuesta también.
// - ctx.db() devuelve la BD SQLite (drizzle/bun-sqlite).
// - ctx.blobs guarda archivos en el disco persistente.
// - ctx.executePrivileged() corre el handler privilegiado registrado
//   para ese contrato, validando petición y respuesta con zod.
// - ctx.invalidateQueries() no hace nada fuera de Muse (el cliente
//   invalida sus propias consultas con React Query).

import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { AppDatabase } from "./db";
import { getDb } from "./db";
import { blobs } from "./blobs";

export { z };
export type { AppDatabase };
export type { blobs };

export type PrivilegedContract<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> = {
  readonly __brand: "@hatch/space-sdk/privileged-contract/v1";
  readonly name: string;
  readonly request: Req;
  readonly response: Res;
  readonly timeoutMs?: number;
};

export function definePrivilegedContracts<
  Specs extends Record<
    string,
    { request: z.ZodType; response: z.ZodType; timeoutMs?: number }
  >,
>(specs: Specs): {
  [K in keyof Specs]: PrivilegedContract<
    Specs[K]["request"],
    Specs[K]["response"]
  >;
} {
  const contracts = {} as Record<string, PrivilegedContract>;
  for (const [name, spec] of Object.entries(specs)) {
    contracts[name] = {
      __brand: "@hatch/space-sdk/privileged-contract/v1",
      name,
      request: spec.request,
      response: spec.response,
      ...(spec.timeoutMs !== undefined
        ? { timeoutMs: spec.timeoutMs }
        : {}),
    };
  }
  return contracts as {
    [K in keyof Specs]: PrivilegedContract<
      Specs[K]["request"],
      Specs[K]["response"]
    >;
  };
}

export type PrivilegedHandler<Contract extends PrivilegedContract> = (
  args: z.infer<Contract["request"]>,
) => Promise<z.infer<Contract["response"]>>;

export type PrivilegedHandlers = {
  format: "hatch-space-privileged-handlers-v1";
  entries: Array<{
    contract: PrivilegedContract;
    handler: PrivilegedHandler<PrivilegedContract>;
  }>;
};

export function definePrivilegedHandlers<
  Contracts extends Record<string, PrivilegedContract>,
>(
  contracts: Contracts,
  handlers: {
    [K in keyof Contracts]?: PrivilegedHandler<Contracts[K]>;
  },
): PrivilegedHandlers {
  const entries: PrivilegedHandlers["entries"] = [];
  for (const [key, handler] of Object.entries(handlers)) {
    if (!handler) continue;
    const contract = contracts[key];
    if (!contract) continue;
    entries.push({
      contract,
      handler: handler as PrivilegedHandler<PrivilegedContract>,
    });
  }
  return {
    format: "hatch-space-privileged-handlers-v1",
    entries,
  };
}

export type ActionDefinition<
  Req extends z.ZodType = z.ZodType,
  Res extends z.ZodType = z.ZodType,
> = {
  readonly __brand: "@hatch/space-sdk/action/v1";
  readonly request: Req;
  readonly response: Res;
  readonly description?: string;
  readonly privileged?: readonly PrivilegedContract[];
  readonly handler: (
    ctx: Ctx,
    args: z.infer<Req>,
  ) => Promise<z.infer<Res>>;
};

export function defineAction<
  Req extends z.ZodType,
  Res extends z.ZodType,
>(spec: {
  request: Req;
  response: Res;
  description?: string;
  privileged?: readonly PrivilegedContract[];
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}): ActionDefinition<Req, Res> {
  return {
    __brand: "@hatch/space-sdk/action/v1",
    ...spec,
  };
}

// Como en el SDK: el handler admite args:any para que `satisfies
// ActionsModule` no falle con las firmas concretas de cada acción.
export type ActionsModule = Record<
  string,
  Omit<ActionDefinition, "handler"> & {
    handler: (ctx: Ctx, args: never) => Promise<unknown>;
  }
>;

export interface Ctx {
  readonly slug: string;
  readonly invocationId: string;
  db: <_TSchema extends Record<string, unknown> = Record<string, never>>() => AppDatabase;
  readonly blobs: typeof blobs;
  executePrivileged<C extends PrivilegedContract>(
    contract: C,
    args: z.infer<C["request"]>,
  ): Promise<z.infer<C["response"]>>;
  invalidateQueries(): void;
}

export function createCtx(
  handlers: PrivilegedHandlers,
  invocationId?: string,
): Ctx {
  const byName = new Map(
    handlers.entries.map((entry) => [entry.contract.name, entry]),
  );
  return {
    slug: "el-mariachi-pedidos",
    invocationId: invocationId ?? randomUUID(),
    db: () => getDb(),
    blobs,
    async executePrivileged<C extends PrivilegedContract>(
      contract: C,
      args: z.infer<C["request"]>,
    ): Promise<z.infer<C["response"]>> {
      const entry = byName.get(contract.name);
      if (!entry) {
        throw new Error(
          `ctx.executePrivileged(${contract.name}) no está disponible.`,
        );
      }
      const parsedArgs = contract.request.parse(args);
      const result = await entry.handler(parsedArgs);
      return contract.response.parse(result) as z.infer<C["response"]>;
    },
    invalidateQueries() {
      // Fuera de Muse no hay caché del servidor que invalidar.
    },
  };
}
