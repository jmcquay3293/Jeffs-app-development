# Getting Started — Mobile EMR Platform

This guide walks you through setting up the project for local development.
No prior coding experience required — follow each step in order.

---

## Prerequisites

You need to install these tools first. Each link goes to the official install page.

| Tool | What it does | Install |
|---|---|---|
| **Node.js 20+** | Runs JavaScript code | nodejs.org (choose LTS version) |
| **pnpm** | Package manager (like npm, but faster) | Run: `npm install -g pnpm` |
| **Docker Desktop** | Runs the local database | docker.com/products/docker-desktop |
| **Git** | Version control (already installed) | — |
| **VS Code** | Code editor (recommended) | code.visualstudio.com |

---

## Step 1: Install Dependencies

Open a terminal in the project folder and run:

```bash
pnpm install
```

This downloads all the code libraries the project needs (~2 minutes first time).

---

## Step 2: Set Up Environment Variables

```bash
cp .env.example .env
```

This creates your `.env` file. Open it in VS Code and fill in values.
For local development, the defaults work without any AWS credentials.

---

## Step 3: Start the Local Database

```bash
pnpm docker:up
```

This starts PostgreSQL on your machine in a Docker container.
You can view your database at: http://localhost:5050
- Email: admin@local.dev
- Password: admin
- Server: postgres, Username: emr_user, Password: emr_password

---

## Step 4: Set Up the Database Schema

```bash
pnpm db:migrate
```

This creates all the database tables defined in `apps/api/prisma/schema.prisma`.

---

## Step 5: Start the Backend API

```bash
pnpm --filter api dev
```

The API server starts at http://localhost:3001
Test it: http://localhost:3001/health — should return `{"status":"ok"}`

---

## Step 6: Start the Mobile App (iOS Simulator)

```bash
pnpm --filter mobile dev
```

Then press `i` to open the iOS simulator.
You need Xcode installed for the iOS simulator (free, from the Mac App Store).

---

## Project Structure

```
Jeffs-app-development/
├── apps/
│   ├── api/          Backend server (Node.js)
│   ├── mobile/       iPhone app (React Native)
│   ├── web/          Web dashboard (React)
│   └── extension/    Chrome extension
├── packages/
│   ├── types/        Shared data types
│   ├── crypto/       Encryption utilities
│   ├── audit/        HIPAA audit logging
│   └── fhir-client/  EMR connection
├── infra/
│   ├── docker/       Local development database
│   └── terraform/    AWS cloud infrastructure
└── docs/             Documentation
```

---

## Connecting to an EMR

To connect to an EMR (like Epic or Cerner):

1. Register your app with the EMR vendor (get a `client_id`)
2. In the web app admin panel → Settings → EMR Connection
3. Enter your EMR's FHIR base URL and client ID
4. Complete the SMART on FHIR OAuth flow

EMR FHIR URLs:
- **Epic sandbox**: https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4
- **Cerner sandbox**: https://fhir-ehr-code.cerner.com/r4/ec2458f2-1e24-41c8-b71b-0e701af7583d

---

## Need Help?

- Check the error message in the terminal
- Review the `.env.example` file for required values
- The most common issue is forgetting to run `pnpm docker:up` first
