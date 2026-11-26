import { createFileRoute } from "@tanstack/react-router";
import { ClientApp } from "@/covert/ClientApp";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Covert Tickets — Events, Fans & Door Operations" },
      { name: "description", content: "The Covert Tickets workspace for event sales, fan relationships, campaigns, and door validation." },
      { property: "og:title", content: "Covert Tickets" },
      { property: "og:description", content: "Event sales, fan relationships, campaigns, and door validation in one Covert workspace." },
    ],
  }),
  component: ClientApp,
});
