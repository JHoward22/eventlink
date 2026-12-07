import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MobileHeader, MobileScreen } from "./MobileShell";

describe("MobileScreen", () => {
  it("collapses the header space while scrolling down and restores it while scrolling up", () => {
    const { container } = render(
      <MobileScreen header={<MobileHeader title="Events" />}>
        <section>Event list</section>
      </MobileScreen>,
    );

    const main = container.querySelector("main");
    const headerShell = screen.getByRole("banner").parentElement?.parentElement;

    expect(main).not.toBeNull();
    expect(headerShell).toHaveClass("h-[62px]", "md:h-[68px]");

    if (!main) return;

    main.scrollTop = 80;
    fireEvent.scroll(main);
    expect(headerShell).toHaveClass("h-0");

    main.scrollTop = 60;
    fireEvent.scroll(main);
    expect(headerShell).toHaveClass("h-[62px]", "md:h-[68px]");
  });
});
