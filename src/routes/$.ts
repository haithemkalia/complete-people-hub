import { createFileRoute } from "@tanstack/react-router";

// Chemins sans extension (ouverture directe, favoris) : application ou connexion. Un fichier inconnu reste un 404.
export const Route = createFileRoute("/$")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleFallback } = await import("@/lib/crm/app.server");
        return handleFallback(request);
      },
    },
  },
});
