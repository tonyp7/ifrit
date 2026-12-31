import { randomUUID } from "node:crypto";

import { expect, type APIRequestContext, type APIResponse } from "@playwright/test";

import type { Account } from "./accounts";

/** A short unique tail, so that records of different tests never look alike. */
export function uniqueSuffix(): string {
  return randomUUID().slice(0, 8);
}

/** Today as the application sees it in these tests, which run in UTC. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

async function created<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), `${response.url()}: ${await response.text()}`).toBe(true);
  return (await response.json()) as T;
}

export interface Named {
  id: string;
  name: string;
}

/** Needs an administrator's session. */
export async function createCompany(
  api: APIRequestContext,
  {
    vendor = false,
    name = `E2E ${vendor ? "Vendor" : "Client"} ${uniqueSuffix()}`,
    tradingName,
    defaultPaymentTerms,
  }: {
    vendor?: boolean;
    name?: string;
    tradingName?: string;
    defaultPaymentTerms?: string | null;
  } = {},
): Promise<Named> {
  const company = await created<{ id: string }>(
    await api.post("/api/companies", {
      data: {
        legal_name: name,
        trading_name: tradingName,
        country_of_registration: "BE",
        is_vendor: vendor,
        ...(defaultPaymentTerms !== undefined
          ? { default_payment_terms: defaultPaymentTerms }
          : {}),
      },
    }),
  );
  return { id: company.id, name };
}

export async function userId(api: APIRequestContext): Promise<string> {
  return (await created<{ id: string }>(await api.get("/api/auth/me"))).id;
}

export interface ProjectOptions {
  client: Named;
  vendor: Named;
  managerIds: string[];
  type?: "time_and_material" | "fixed_price" | "capped_tm";
  status?: "draft" | "active" | "closed";
  name?: string;
}

/** Needs a manager's session, as do the other project builders. */
export async function createProject(
  api: APIRequestContext,
  {
    client,
    vendor,
    managerIds,
    type = "time_and_material",
    status = "active",
    name = `E2E Project ${uniqueSuffix()}`,
  }: ProjectOptions,
): Promise<Named> {
  const project = await created<{ id: string }>(
    await api.post("/api/projects", {
      data: {
        name,
        client_company_id: client.id,
        vendor_company_id: vendor.id,
        invoicing_currency: "EUR",
        project_type: type,
        status,
        project_manager_ids: managerIds,
      },
    }),
  );
  return { id: project.id, name };
}

export async function addServiceLine(
  api: APIRequestContext,
  project: Named,
  consultantIds: string[],
): Promise<Named> {
  const name = `E2E Line ${uniqueSuffix()}`;
  const line = await created<{ id: string }>(
    await api.post(`/api/projects/${project.id}/service-lines`, {
      data: { name, quantity: "100", uom: "hours", unit_price: "80", user_ids: consultantIds },
    }),
  );
  return { id: line.id, name };
}

/** Replaces who is assigned to a line made by `addServiceLine`. */
export async function assignServiceLine(
  api: APIRequestContext,
  project: Named,
  line: Named,
  consultantIds: string[],
): Promise<void> {
  await created(
    await api.patch(`/api/projects/${project.id}/service-lines/${line.id}`, {
      data: {
        name: line.name,
        quantity: "100",
        uom: "hours",
        unit_price: "80",
        user_ids: consultantIds,
      },
    }),
  );
}

export async function deleteServiceLine(
  api: APIRequestContext,
  project: Named,
  line: Named,
): Promise<void> {
  const response = await api.delete(`/api/projects/${project.id}/service-lines/${line.id}`);
  expect(response.ok(), await response.text()).toBe(true);
}

export async function setProjectStatus(
  api: APIRequestContext,
  project: Named,
  status: "active" | "closed",
): Promise<void> {
  const current = await created<Record<string, unknown>>(
    await api.get(`/api/projects/${project.id}`),
  );
  await created(
    await api.patch(`/api/projects/${project.id}`, {
      data: { ...current, status },
    }),
  );
}

/** Locks one day of a consultant's line. Needs a manager's session. */
export async function lockDay(
  api: APIRequestContext,
  consultantId: string,
  line: Named,
  date: string,
): Promise<void> {
  const response = await api.put("/api/time-entries/lock", {
    data: {
      user_id: consultantId,
      service_line_id: line.id,
      start_date: date,
      end_date: date,
      locked: true,
    },
  });
  expect(response.status(), await response.text()).toBe(200);
}

export async function uploadProjectFile(
  api: APIRequestContext,
  project: Named,
): Promise<Named> {
  const name = `e2e-document-${uniqueSuffix()}.txt`;
  const file = await created<{ id: string }>(
    await api.post(`/api/projects/${project.id}/files`, {
      multipart: {
        file: { name, mimeType: "text/plain", buffer: Buffer.from(`Contents of ${name}\n`) },
      },
    }),
  );
  return { id: file.id, name };
}

/** Needs the session of the consultant whose time it is. */
export async function enterTime(
  api: APIRequestContext,
  line: Named,
  hours: number,
  date = today(),
): Promise<void> {
  const response = await api.put("/api/time-entries", {
    data: [{ service_line_id: line.id, date, hours: String(hours) }],
  });
  expect(response.status(), await response.text()).toBe(200);
}

export interface Engagement {
  manager: Account;
  consultant: Account;
  client: Named;
  vendor: Named;
  project: Named;
  line: Named;
}

/**
 * Gives an engagement's companies what an invoice needs to be complete: a postal address on
 * each, and a bank account for the vendor to be paid into. Needs an administrator's session.
 */
export async function makeBillable(
  api: APIRequestContext,
  { client, vendor }: Pick<Engagement, "client" | "vendor">,
): Promise<void> {
  for (const company of [client, vendor]) {
    await created(
      await api.post(`/api/companies/${company.id}/addresses`, {
        data: { ...postalAddress(company), address_type: "registered", is_primary: true },
      }),
    );
  }
  await created(
    await api.post(`/api/companies/${vendor.id}/payee-accounts`, {
      data: { ...payee(), is_primary: true },
    }),
  );
}

function postalAddress({ name }: Named) {
  return { line1: `1 ${name} Street`, city: "Ghent", postal_zone: "9000", country_code: "BE" };
}

function payee() {
  return {
    payment_means_code: "58",
    account_scheme: "iban",
    account_identifier: "BE71096123456769",
    currency_code: "EUR",
  };
}

/** A draft of one line, 10 hours at 80, ready to be issued. Needs a billing session. */
export async function createDraftInvoice(
  api: APIRequestContext,
  { client, vendor, project, line }: Engagement,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const draft = await created<{ id: string }>(
    await api.post("/api/invoices", {
      data: {
        project_id: project.id,
        bill_from: { name: vendor.name, address: postalAddress(vendor) },
        bill_to: { name: client.name, address: postalAddress(client) },
        payment_terms: "net_30",
        payee: payee(),
        lines: [{ description: line.name, quantity: "10", uom: "hours", unit_price: "80" }],
        ...overrides,
      },
    }),
  );
  return draft.id;
}

/** An address of a company, its first line saying which. Needs an administrator's session. */
export async function addAddress(
  api: APIRequestContext,
  company: Named,
  type: "registered" | "bill_to" | "postal",
  line1: string,
): Promise<void> {
  await created(
    await api.post(`/api/companies/${company.id}/addresses`, {
      data: {
        ...postalAddress(company),
        line1,
        address_type: type,
        is_primary: true,
      },
    }),
  );
}

export async function addPayeeAccount(
  api: APIRequestContext,
  company: Named,
  { currency, name }: { currency: string; name: string },
): Promise<void> {
  await created(
    await api.post(`/api/companies/${company.id}/payee-accounts`, {
      data: { ...payee(), currency_code: currency, account_name: name, is_primary: true },
    }),
  );
}

/** Needs a manager's session. */
export async function addMilestone(
  api: APIRequestContext,
  project: Named,
  description: string,
  value: string,
): Promise<string> {
  const milestone = await created<{ id: string }>(
    await api.post(`/api/projects/${project.id}/billing-milestones`, {
      data: { description, value },
    }),
  );
  return milestone.id;
}
