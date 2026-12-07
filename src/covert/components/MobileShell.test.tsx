import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MobileHeader, MobileScreen } from "./MobileShell";

describe("MobileScreen", () => {
  // The header reacts once per animation frame; run frames right away so each scroll is checked.
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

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
    expect(headerShell).toHaveClass("pointer-events-none");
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
    expect(headerShell).toHaveClass("h-[62px]", "md:h-[68px]", "pointer-events-auto");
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

  it("keeps the header hidden until a pinned section has unlocked", () => {
    const { container } = render(
      <MobileScreen header={<MobileHeader title="Event profile" />}>
        <div data-mobile-header-lock>Section tabs</div>
        <section>Event details</section>
      </MobileScreen>,
    );

    const main = container.querySelector("main");
    const lockedSection = container.querySelector<HTMLElement>("[data-mobile-header-lock]");
    const headerContainer = screen.getByRole("banner").parentElement;

    expect(main).not.toBeNull();
    expect(lockedSection).not.toBeNull();
    if (!main || !lockedSection) return;

    Object.defineProperties(main, {
      clientHeight: { configurable: true, value: 200 },
      scrollHeight: { configurable: true, value: 600 },
    });
    main.getBoundingClientRect = () => ({ top: 0, bottom: 200 }) as DOMRect;

    let sectionTop = 0;
    lockedSection.getBoundingClientRect = () =>
      ({ top: sectionTop, bottom: sectionTop + 40 }) as DOMRect;

    main.scrollTop = 100;
    fireEvent.scroll(main);
    expect(headerContainer).toHaveStyle({ transform: "translateY(-100%)" });

    main.scrollTop = 60;
    fireEvent.scroll(main);
    expect(headerContainer).toHaveStyle({ transform: "translateY(-100%)" });

    sectionTop = 20;
    main.scrollTop = 40;
    fireEvent.scroll(main);
    expect(headerContainer).toHaveStyle({ transform: "translateY(0)" });
  });
});
