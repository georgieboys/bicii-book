import type { ServiceOption } from "@/lib/domain/services";

/**
 * The services whose name or category contains every word of `q`
 * (case-insensitive), in the order given. The catalog is small, so intake
 * and the service pickers filter the whole list in the browser.
 */
export function matchServices(services: ServiceOption[], q: string): ServiceOption[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  return services.filter((s) => {
    const haystack = `${s.name} ${s.categoryName}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}
