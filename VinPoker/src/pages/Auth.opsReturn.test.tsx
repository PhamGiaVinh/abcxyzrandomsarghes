import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import Auth from "./Auth";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff" }, loading: false }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const location = Object.getOwnPropertyDescriptor(window, "location");
afterEach(() => {
  if (location) Object.defineProperty(window, "location", location);
});

it.each(["/ops/floor/tournaments/t1/tables?club=c1", "/ops/cashier/tour?club=c2"])(
  "keeps the requested Ops club after sign-in at %s", (target) => {
    const replace = vi.fn();
    const search = "?next=" + encodeURIComponent(target);
    const origin = "https://vinpoker.vercel.app";
    Object.defineProperty(window, "location", {
      configurable: true, value: { origin, search, hash: "#login", replace },
    });
    render(<MemoryRouter initialEntries={["/auth" + search]}><Auth /></MemoryRouter>);
    expect(replace).toHaveBeenCalledWith(origin + target);
  },
);
