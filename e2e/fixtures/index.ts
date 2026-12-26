import { test as base, type APIRequestContext } from "@playwright/test";

import { createAccount, SEED_ADMIN, signIn, type Account, type Role } from "./accounts";
import { forwardedHeaders, randomClientAddress } from "./client";

export { expect } from "@playwright/test";

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

interface TestFixtures {
  /** A new account with exactly these roles, for tests that change or sign out of it. */
  newAccount: (roles: Role[]) => Promise<Account>;
}

interface TestOptions {
  /** Start the test already signed in with this role: `test.use({ role: "manager" })`. */
  role: Role | undefined;
}

interface WorkerFixtures {
  adminApi: APIRequestContext;
  roleState: (role: Role) => Promise<StorageState>;
}

export const test = base.extend<TestFixtures & TestOptions, WorkerFixtures>({
  role: [undefined, { option: true }],

  // Every page and request of a test comes from that test's own client address.
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use) => {
    await use({ ...extraHTTPHeaders, ...forwardedHeaders(randomClientAddress()) });
  },

  adminApi: [
    async ({ playwright }, use, workerInfo) => {
      const api = await playwright.request.newContext({
        baseURL: workerInfo.project.use.baseURL,
        extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
      });
      await signIn(api, SEED_ADMIN);
      await use(api);
      await api.dispose();
    },
    { scope: "worker" },
  ],

  // One account per role for each worker, signed in once. Its session is shared by the tests
  // of that worker, so they must not sign out of it: signing out revokes every session of the
  // account. Use `newAccount` for that.
  roleState: [
    async ({ playwright, adminApi }, use, workerInfo) => {
      const states = new Map<Role, StorageState>();
      await use(async (role) => {
        let state = states.get(role);
        if (!state) {
          const account = await createAccount(adminApi, [role]);
          const api = await playwright.request.newContext({
            baseURL: workerInfo.project.use.baseURL,
            extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
          });
          await signIn(api, account);
          state = await api.storageState();
          await api.dispose();
          states.set(role, state);
        }
        return state;
      });
    },
    { scope: "worker" },
  ],

  storageState: async ({ role, roleState }, use) => {
    await use(role ? await roleState(role) : undefined);
  },

  newAccount: async ({ adminApi }, use) => {
    await use((roles) => createAccount(adminApi, roles));
  },
});
