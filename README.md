# Vasool AI

**AI-powered multilingual invoice collection assistant for small and medium businesses.**

Vasool AI helps accounts teams follow up on overdue invoices, speak with customers in the language they are comfortable with, and record the next action — without having to manually track every outstanding payment.

[Open the live demo](https://vasool-ai-three.vercel.app/) · [Source repository](https://github.com/gauthamap/vasool-ai)

> **Demo only:** The application uses fictional business data and a laptop microphone to simulate a collection call. It does not make telephone calls, send payment requests, or process real payments.

## The problem

Small businesses often sell on credit. When invoices become overdue, accounts teams must identify eligible customers, check multiple invoices, make repetitive follow-up calls, handle language differences and track commitments. Spreadsheets and manual calls make it difficult to maintain a consistent collection process.

## The solution

Vasool AI brings invoice management and AI-assisted follow-ups into one workspace:

1. Import or add customer invoices and review outstanding balances.
2. Identify customers eligible for follow-up, grouping their overdue invoices into a single conversation.
3. Simulate a natural voice conversation with a multilingual Sarvam AI agent using your laptop microphone.
4. Review the agent's suggested outcome before recording it.
5. Track commitments, callbacks, disputes and other exceptions until they are resolved.

The accounts team remains in control. The AI assists with the conversation and proposes the next step; it does not autonomously initiate real calls or move money.

## Product capabilities

| Area | What it does |
| --- | --- |
| Collections overview | Outstanding and overdue balances, payment commitments, aging buckets, collection queue and items needing attention. |
| Customers | Search customer accounts, review invoice history, preferred language and consent to follow-up. |
| Invoices | Search and filter invoices by payment status, add individual invoices or import a CSV, and record external payments. |
| AI collections | Group eligible overdue invoices by customer and launch a simulated collection conversation with the relevant invoice context. |
| Follow-ups | Track confirmed payment commitments and scheduled callback reminders. |
| Needs attention | Route disputes, exceptions and other cases requiring human review. |
| Activity history | Review recorded actions and conversation outcomes, including simulated payment links. |
| Demo settings | Load 25 fictional customers and 80 invoices, add a new test customer with three overdue invoices, or reset generated demo data. |

### Collection eligibility

The queue is derived from outstanding invoices that are already overdue and not paused for collection. Customers must have granted consent and must not be suppressed or held by an applicable commitment, reminder or human-review outcome. The agent is instructed to confirm that the person is the authorized accounts contact before discussing invoice details.

### Multilingual conversation experience

| Language mode | Example customer response |
| --- | --- |
| English | Yes, I handle the accounts. What is the outstanding balance? |
| Tamil | ஆம், நான் கணக்குகளை கவனிக்கிறேன். நிலுவைத் தொகை எவ்வளவு? |
| Hindi | हाँ, मैं खाते संभालता हूँ। कुल बकाया कितना है? |
| Hinglish | Haan, main accounts handle karta hoon. Total outstanding kitna hai? |
| Tanglish | ஆமாம், நான் accounts handle பண்றேன். Total pending amount எவ்வளவு? |

The live conversation supports voice input, voice playback, a visible transcript, typed input and hands-free turn-taking. The conversation can switch naturally between the five supported modes. An optional **experimental realtime streaming** mode is available; use standard hands-free or typed input if your browser or network does not support it.

A **scripted rehearsal** mode offers predictable demo scenarios without requiring a Sarvam API call.

### Possible outcomes

- Payment commitment with an expected date
- Callback reminder
- Human review for disputes or hardship
- Simulated payment link
- Do-not-contact preference
- No answer

Outcomes require operator confirmation before they are recorded. Recorded outcomes feed the follow-up and activity views; payment commitments and other applicable holds affect future collection eligibility. An external payment can be recorded against an invoice, but no actual money is transferred.

## Demo walkthrough

1. Visit the [live demo](https://vasool-ai-three.vercel.app/) and sign in with an authorized demo account.
2. Open **Overview** to review the collection metrics and outstanding aging.
3. Open **Customers** or **Invoices** to inspect the records and use search or filters.
4. In **Demo settings**, select **Add test customer** to create a fresh, fictional customer with three overdue invoices. Use **Load demo data** only when the workspace needs sample records.
5. Select the test customer from **AI collections** and start a conversation.
6. Choose **Live Sarvam AI**, select a language, and enable hands-free mode. Allow microphone access when prompted. For a reliable backup, use typed responses or scripted rehearsal.
7. Act as the customer: confirm that you handle accounts, ask about the outstanding balance, and promise to pay on a specific future date.
8. Review the suggested **Payment commitment**, then select **Confirm and record**.
9. Open **Follow-ups** and **Activity history** to verify that the outcome was stored and that the customer is no longer eligible while on hold.

**Alternative scenarios:** request a callback, dispute the invoice, request a simulated payment link, or opt out of follow-ups.

Resetting generated demo data clears its generated conversation outcomes. Do not reset an active demonstration workspace unless you intend to remove that history.

## How it works

```mermaid
flowchart LR
    A[Accounts team] --> B[Next.js workspace]
    B --> C[(Supabase Auth and Postgres)]
    B --> D[Authenticated Next.js agent API]
    D --> E[Sarvam speech recognition]
    D --> F[Sarvam conversational AI]
    D --> G[Sarvam voice synthesis]
    G --> B
    B --> H[Review and confirm outcome]
    H --> C
```

| Technology | Role |
| --- | --- |
| Next.js / React | Dashboard, customer and invoice workflows, conversation interface, server API routes. |
| Supabase | Authentication and persistent customer, invoice and collection-action records. |
| Sarvam AI | Speech-to-text, multilingual conversation generation and text-to-speech. The optional realtime path uses streaming recognition and voice output. |
| Vercel | Hosting and deployment. |
| GitHub Actions | Automated build checks on repository changes. |

Live Sarvam calls go through the application server; the Sarvam API key must never be included in browser code.

## Development setup

### Prerequisites

- A compatible Node.js and npm installation (see `package.json` for the required version).
- An authorized Supabase project with the Vasool AI schema, authentication users, owner-scoped access policies and database functions.
- A Sarvam API key with access to the required speech and conversational models.
- A browser with microphone permission for voice testing (HTTPS or localhost).

### 1. Clone and install

```bash
git clone https://github.com/gauthamap/vasool-ai.git
cd vasool-ai
npm install
```

### 2. Set environment variables

Create a local `.env.local` file (do not commit it):

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
SARVAM_API_KEY=YOUR_SARVAM_API_KEY
```

The two Supabase browser configuration values are intended for client use with appropriate database policies. Keep `SARVAM_API_KEY` exclusively on the server. Never expose a Supabase service-role key, a database password or a real customer credential in this repository.

For Vercel, configure the same variables in the appropriate project's environment settings and redeploy.

### 3. Configure the database

The demo environment uses Supabase tables for `customers`, `invoices` and `collection_actions`, along with a demo-data registry and the `vasool_demo_workspace` database function.

The deployed project's database has been configured through Supabase. A fresh project needs the corresponding schema, constraints, row-level security policies and functions before the application can run end to end. Coordinate with the project owner for the database setup; the README does not claim that a blank Supabase project is sufficient.

Create an authorized test user under Supabase Authentication. Use only fictional customer records for development and demo testing.

### 4. Run and build

```bash
npm run dev
```

Open `http://localhost:3000`.

```bash
npm run build
```

The GitHub Actions workflow checks the application build. Vercel also builds deployments from the connected repository.

### CSV import

Use the in-app template or these column names:

```csv
customer_code,business_name,contact_name,email,phone,preferred_language,invoice_number,due_date,invoice_amount,outstanding_amount
```

Use ISO dates (`YYYY-MM-DD`), numeric amounts in INR, unique invoice numbers and customer preferred-language values (`en`, `ta`, `hi`, `unknown`). Hinglish and Tanglish are selectable at conversation time. Review consent before enabling AI follow-ups.

## Current scope and limitations

- This is a functional demo, not a production collections service.
- Voice quality and latency depend on microphone/browser permissions, network connectivity and Sarvam model availability.
- Realtime streaming is experimental; standard hands-free, typed input and rehearsal are fallback paths.
- AI-generated outcomes require human review. Generated language can vary between sessions.
- No telephony integration, outbound email/SMS/WhatsApp delivery, payment gateway or automatic bank reconciliation is enabled.
- Do not use real customer financial data, sensitive personal information, OTPs or credentials for the demo.
- Production use would require additional security, privacy, operational and compliance review.

## Project status

The project demonstrates the end-to-end collection workflow — from invoices, eligibility and multilingual conversation through review, confirmed outcomes and follow-up tracking — using fictional data.
