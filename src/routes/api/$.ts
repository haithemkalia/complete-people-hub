import { createFileRoute } from "@tanstack/react-router";

// Toutes les routes /api/* du CRM (authentification, clients, planning, facturation, trésorerie…).
// Chaque route vérifie elle-même la session et les autorisations de l'employé.
async function handle({ request }: { request: Request }): Promise<Response> {
  const { handleApi } = await import("@/lib/crm/app.server");
  return handleApi(request);
}

export const Route = createFileRoute("/api/$")({
  server: { handlers: { GET: handle, POST: handle, PUT: handle, DELETE: handle } },
});
