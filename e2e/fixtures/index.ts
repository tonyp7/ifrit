import { test as base, type APIRequestContext } from "@playwright/test";

import { createAccount, SEED_ADMIN, signIn, type Account, type Role } from "./accounts";
import { forwardedHeaders, randomClientAddress } from "./client";
import {
  addServiceLine,
  createCompany,
  createProject,
  userId,
  type Engagement,
  type ProjectOptions,
} from "./data";

export { expect } from "@playwright/test";

type StorageState = Awaited<ReturnType<APIRequestContext["storageState"]>>;

interface TestFixtures {
  /** A new account with exactly these roles, for tests that change or sign out of it. */
  newAccount: (roles: Role[]) => Promise<Account>;
  /** A separate API session signed in as this account, closed when the test ends. */
  apiFor: (account: Account) => Promise<APIRequestContext>;
  /**
   * A project between new companies, run by a new manager, with one service line that a new
   * consultant is assigned to.
   */
  newEngagement: (options?: Pick<ProjectOptions, "type" | "status">) => Promise<Engagement>;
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

  apiFor: async ({ playwright, baseURL }, use) => {
    const sessions: APIRequestContext[] = [];
    await use(async (account) => {
      const api = await playwright.request.newContext({
        baseURL,
        // Empty, so that a test's signed-in role is not carried into this session.
        storageState: { cookies: [], origins: [] },
        extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
      });
      sessions.push(api);
      await signIn(api, account);
      return api;
    });
    await Promise.all(sessions.map((api) => api.dispose()));
  },

  newEngagement: async ({ adminApi, newAccount, apiFor }, use) => {
    await use(async (options) => {
      const manager = await newAccount(["manager"]);
      const consultant = await newAccount(["consultant"]);
      const client = await createCompany(adminApi);
      const vendor = await createCompany(adminApi, { vendor: true });
      const managerApi = await apiFor(manager);
      const project = await createProject(managerApi, {
        ...options,
        client,
        vendor,
        managerIds: [await userId(managerApi)],
      });
      const consultantId = await userId(await apiFor(consultant));
      const line = await addServiceLine(managerApi, project, [consultantId]);
      return { manager, consultant, client, vendor, project, line };
    });
  },
});
