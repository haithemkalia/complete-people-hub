import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/tresorerie.html")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleTresorerie } = await import("@/lib/crm/app.server");
        return handleTresorerie(request);
      },
    },
  },
});
