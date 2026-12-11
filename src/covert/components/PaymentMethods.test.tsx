import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PaymentMethods } from "./CustomerViews";

describe("Profile › Payment methods", () => {
  it("explains that Stripe Link remembers cards and EventLink stores none", () => {
    render(<PaymentMethods />);
    expect(screen.getByRole("region", { name: "Payment methods" })).toBeInTheDocument();
    expect(screen.getByText("Stripe Link")).toBeInTheDocument();
    expect(screen.getByText("EventLink never stores your card number.")).toBeInTheDocument();
    // No saved-card list or Add card button any more.
    expect(screen.queryByRole("button", { name: /Add card/ })).not.toBeInTheDocument();
  });
});
