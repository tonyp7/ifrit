import { randomUUID } from "node:crypto";

import { expect, type APIRequestContext } from "@playwright/test";

export type Role = "administrator" | "manager" | "billing" | "consultant";

export interface Account {
  email: string;
  password: string;
  fullName: string;
}

/** The administrator the stack is seeded with; see docker-compose.e2e.yml. */
export const SEED_ADMIN = {
  email: "admin@e2e.example",
  password: "e2e-only-admin-password",
};

export async function signIn(
  api: APIRequestContext,
  { email, password }: Pick<Account, "email" | "password">,
): Promise<void> {
  const response = await api.post("/api/auth/login", { data: { email, password } });
  expect(response.status(), `sign-in of ${email}`).toBe(200);
}

/** Creates a new local account with exactly these roles, through an administrator's session. */
export async function createAccount(
  adminApi: APIRequestContext,
  roles: Role[],
): Promise<Account> {
  const id = randomUUID();
  const account = {
    email: `e2e-${id}@e2e.example`,
    password: `pw-${id}`,
    fullName: `E2E ${roles.join(" ")} ${id.slice(0, 8)}`,
  };
  const response = await adminApi.post("/api/users", {
    data: {
      name_id: account.email,
      full_name: account.fullName,
      password: account.password,
      roles,
    },
  });
  expect(response.status(), await response.text()).toBe(201);
  return account;
}
