import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const documents = [
  {
    document: "promoter_agreement" as const,
    version: "2026-12-placeholder-v1",
    title: "Promoter Agreement",
    publishedAt: "2026-12-01T00:00:00Z",
  },
  {
    document: "platform_terms" as const,
    version: "2026-12-placeholder-v1",
    title: "Platform Terms",
    publishedAt: "2026-12-01T00:00:00Z",
  },
];
const service = {
  getLegalDocuments: vi.fn(),
  createOrganization: vi.fn(),
  acceptLegal: vi.fn(),
};
vi.mock("../services", () => ({ getTicketingService: () => service }));

import { LegalAcceptancePrompt, OrganizationSetup } from "./TrustPrompts";

beforeEach(() => {
  service.getLegalDocuments.mockReset().mockResolvedValue(documents);
  service.createOrganization.mockReset().mockResolvedValue({
    id: "00000000-0000-0000-0000-000000000001",
    name: "Café Nights",
    slug: "cafe-nights",
  });
  service.acceptLegal.mockReset().mockResolvedValue({
    organizationId: "00000000-0000-0000-0000-000000000001",
    required: false,
    missing: [],
  });
});

describe("organization trust setup", () => {
  it("requires both current agreements and sends their versions atomically", async () => {
    const onCreated = vi.fn();
    render(<OrganizationSetup onCreated={onCreated} />);
    fireEvent.change(screen.getByLabelText("Organization name"), {
      target: { value: "Café Nights" },
    });
    expect(screen.getByLabelText("Page address")).toHaveValue("cafe-nights");
    const create = screen.getByRole("button", { name: "Create organization" });
    expect(create).toBeDisabled();
    const checks = await screen.findAllByRole("checkbox");
    checks.forEach((check) => fireEvent.click(check));
    fireEvent.click(create);
    await waitFor(() =>
      expect(service.createOrganization).toHaveBeenCalledWith({
        name: "Café Nights",
        slug: "cafe-nights",
        documents: {
          promoter_agreement: "2026-12-placeholder-v1",
          platform_terms: "2026-12-placeholder-v1",
        },
      }),
    );
    expect(onCreated).toHaveBeenCalled();
  });

  it("lets an existing owner defer without accepting", async () => {
    const onLater = vi.fn();
    render(
      <LegalAcceptancePrompt
        status={{
          organizationId: "00000000-0000-0000-0000-000000000001",
          required: true,
          missing: documents.map(({ document, version, title }) => ({ document, version, title })),
        }}
        onAccepted={vi.fn()}
        onLater={onLater}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Later" }));
    expect(onLater).toHaveBeenCalled();
    expect(service.acceptLegal).not.toHaveBeenCalled();
  });
});
