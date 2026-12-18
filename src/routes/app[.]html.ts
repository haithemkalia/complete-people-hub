import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/app.html")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handleAppHtml } = await import("@/lib/crm/app.server");
        return handleAppHtml(request);
      },
    },
  },
});
