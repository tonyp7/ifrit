import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ServiceLinesTable } from "@/components/projects/ServiceLinesTable";
import type { ServiceLine } from "@/types/project";

const namespacesSeen: unknown[] = [];

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: (ns?: unknown, options?: unknown) => {
      namespacesSeen.push(ns);
      return actual.useTranslation(ns as never, options as never);
    },
  };
});

function serviceLine(overrides: Partial<ServiceLine> = {}): ServiceLine {
  return {
    id: "sl-1",
    project_id: "p-1",
    name: null,
    quantity: "10",
    uom: "hours",
    unit_price: "100",
    value: "1000",
    is_active: true,
    users: [],
    ...overrides,
  };
}

describe("ServiceLinesTable", () => {
  it("loads the timesheet namespace and names unnamed service line actions", () => {
    namespacesSeen.length = 0;
    const html = renderToStaticMarkup(
      <ServiceLinesTable
        projectId="p-1"
        serviceLines={[serviceLine()]}
        onChanged={vi.fn()}
        ensureSaved={vi.fn()}
        readOnly={false}
        minorUnit={2}
      />,
    );

    expect(namespacesSeen[0]).toContain("timesheet");
    expect(html).toContain('aria-label="Edit service line, line 1"');
    expect(html).toContain("Actions for (unnamed service line), line 1");
  });
});
