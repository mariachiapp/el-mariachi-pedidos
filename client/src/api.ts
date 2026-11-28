// Cliente de acciones de la app: mismo contrato que en Muse
// (`api.<accion>(objeto)`), pero contra el servidor propio (POST
// ./actions). `import type { Actions }` es solo de tipos: el bundle
// del navegador nunca arrastra el runtime del servidor.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "./sdk-client";
import type { ApiRequest, ApiResponse } from "./sdk-client";

export const api = createActionClient<typeof Actions>();

// Re-exportados para que el código del cliente pueda hacer:
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// También están disponibles directamente desde "./sdk-client".
export type { ApiRequest, ApiResponse };
