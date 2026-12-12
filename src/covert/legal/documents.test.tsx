import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LegalPage } from "./documents";

describe("public legal pages", () => {
  it.each([
    ["/legal/promoter-agreement", "Promoter Agreement", "promoter_agreement"],
    ["/legal/terms", "Platform Terms", "platform_terms"],
    ["/legal/buyer-terms", "Buyer Terms", "buyer_terms"],
  ] as const)("renders %s without app authentication", (path, title, document) => {
    window.history.replaceState({}, "", path);
    render(<LegalPage document={document} />);
    expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    expect(screen.getAllByText(/placeholder/i).length).toBeGreaterThan(0);
  });
});
