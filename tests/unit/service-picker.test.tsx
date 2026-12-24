import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ServicePicker } from "@/components/domain/service-picker";
import type { ServiceOption } from "@/lib/domain/services";
import { matchServices } from "@/lib/services";

const searchServiceOptions = vi.fn();
vi.mock("@/app/(staff)/jobs/actions", () => ({
  searchServiceOptions: (...args: unknown[]) => searchServiceOptions(...args),
}));

const service = (id: string, name: string, categoryName: string): ServiceOption => ({
  id,
  name,
  description: null,
  categoryId: null,
  categoryName,
  salePrice: "35.00",
  currency: "SGD",
});
const services = [
  service("s1", "Basic Service", "Servicing"),
  service("s2", "Wheel True", "Wheels"),
  service("s3", "Wheel Build", "Wheels"),
];

beforeEach(() => vi.clearAllMocks());

describe("matchServices", () => {
  it("matches every word against the name and the category, in the order given", () => {
    const names = (q: string) => matchServices(services, q).map((s) => s.name);
    expect(names("")).toEqual(["Basic Service", "Wheel True", "Wheel Build"]);
    expect(names("  WHEELS  build ")).toEqual(["Wheel Build"]);
    expect(names("servicing")).toEqual(["Basic Service"]);
    expect(names("wheel basic")).toEqual([]);
  });
});

describe("ServicePicker", () => {
  const enter = () => act(async () => screen.getByRole("combobox").focus());

  it("lists the services as the field is entered and reads them once", async () => {
    searchServiceOptions.mockResolvedValue({ ok: true, data: services });
    render(<ServicePicker />);
    await enter();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Basic ServiceServicing$35.00",
      "Wheel TrueWheels$35.00",
      "Wheel BuildWheels$35.00",
    ]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "wheel" } });
    expect(screen.getAllByRole("option")).toHaveLength(2);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "wheel b" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(searchServiceOptions).toHaveBeenCalledTimes(1);
  });

  it("says so when the list cannot be read, and tries again at the next key", async () => {
    searchServiceOptions.mockResolvedValueOnce({ ok: false, error: "Not now." });
    searchServiceOptions.mockResolvedValue({ ok: true, data: services });
    render(<ServicePicker />);
    await enter();
    expect(screen.getAllByText("Not now.")).toHaveLength(2); // shown, and heard
    await act(async () => {
      fireEvent.change(screen.getByRole("combobox"), { target: { value: "true" } });
    });
    expect(screen.getAllByRole("option")).toHaveLength(1);
  });
});
