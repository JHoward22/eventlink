import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MobileHeader, MobileScreen } from "./MobileShell";

describe("MobileScreen", () => {
  it("slides the header away without changing its layout height and restores it after a clear upward scroll", () => {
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

    Object.defineProperties(main, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 600 },
    });

    main.scrollTop = 80;
    fireEvent.scroll(main);
    expect(headerShell).toHaveClass("h-[62px]", "md:h-[68px]");
    expect(screen.getByRole("banner").parentElement).toHaveStyle({
      transform: "translateY(-100%)",
    });

    main.scrollTop = 74;
    fireEvent.scroll(main);
    expect(screen.getByRole("banner").parentElement).toHaveStyle({
      transform: "translateY(-100%)",
    });

    main.scrollTop = 78;
    fireEvent.scroll(main);
    expect(screen.getByRole("banner").parentElement).toHaveStyle({
      transform: "translateY(-100%)",
    });

    main.scrollTop = 60;
    fireEvent.scroll(main);
    expect(screen.getByRole("banner").parentElement).toHaveStyle({ transform: "translateY(0)" });
    expect(headerShell).toHaveClass("h-[62px]", "md:h-[68px]");
  });

  it("hides after one header height even when the page has a short scroll range", () => {
    const { container } = render(
      <MobileScreen header={<MobileHeader title="Settings" />}>
        <section>Settings</section>
      </MobileScreen>,
    );

    const main = container.querySelector("main");
    const headerShell = screen.getByRole("banner").parentElement?.parentElement;

    expect(main).not.toBeNull();
    if (!main) return;

    Object.defineProperties(main, {
      clientHeight: { configurable: true, value: 500 },
      scrollHeight: { configurable: true, value: 590 },
    });

    main.scrollTop = 70;
    fireEvent.scroll(main);
    expect(headerShell).toHaveClass("h-[62px]", "md:h-[68px]");
    expect(screen.getByRole("banner").parentElement).toHaveStyle({
      transform: "translateY(-100%)",
    });
  });
});
