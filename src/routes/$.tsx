import { createFileRoute } from "@tanstack/react-router";
import { ClientApp } from "@/covert/ClientApp";

// The ported app owns its own paths (/app/*, /events/:id, /tickets, /scan).
export const Route = createFileRoute("/$")({
  head: () => ({
    meta: [
      { title: "Covert Tickets" },
      { name: "description", content: "Buy tickets, retrieve passes, run events and scan at the door with Covert Tickets." },
      { property: "og:title", content: "Covert Tickets" },
      { property: "og:description", content: "Buy tickets, retrieve passes, run events and scan at the door with Covert Tickets." },
    ],
  }),
  component: ClientApp,
});
