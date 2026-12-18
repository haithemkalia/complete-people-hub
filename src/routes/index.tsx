import { createFileRoute } from "@tanstack/react-router";

// La page d'accueil est servie telle quelle par le serveur : l'application si la session est valide,
// sinon la page de connexion d'origine.
export const Route = createFileRoute("/")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleAppShell } = await import("@/lib/crm/app.server");
        return handleAppShell(request);
      },
    },
  },
});
