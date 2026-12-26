# Public health and readiness

## Application Overview

Status: checked against the running app.

Desktop, API requests only. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/service-health/`.

Preconditions: no session. Use the `request` fixture without a signed-in role.

## Test Scenarios

### 1. Service health

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Health and readiness answer without a session

**File:** `e2e/tests/service-health/health-and-ready.spec.ts`

**Steps:**

1. Send `GET /api/health`. - expect: Status 200 - expect: Body is exactly `{"status": "ok"}`
2. Send `GET /api/ready`. - expect: Status 200 - expect: Body is exactly `{"status": "ready"}`
