This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## M6 Evaluation

Run the offline evaluation with:

```bash
npm run evaluate:m6
```

The runner reads the supplied `intents.json` file and evaluates all 40 rows (13 distinct intent texts) with deterministic, isolated fixtures. It runs the production chat orchestrator, dietary/allergen filters, cart constraint helper and autonomous order policy. The MCP and model responses are local mocks; no Supabase, Gemini, Google Maps, network, real user data or real order is used. `place_order` attempts are checked for an orchestrator block and never reach an MCP server.

The report counts an offline case as successful only when its fixture assertions pass. The offline task success rate is not a live Gemini task success rate. Natural language quality, real restaurant availability and database enforcement remain unverified by this runner. Tool-call counts include model-requested calls that the orchestrator blocks. Latency measures local fixture orchestration only. API cost is not measured because the runner makes no external API calls.

Last run in this workspace:

| Metric | Result |
| --- | ---: |
| Intents evaluated | 40 |
| Distinct intent texts | 13 |
| Offline fixture assertions | 40 successful, 0 failed, 0 skipped |
| Offline assertion success rate | 100% (40/40) |
| Live Gemini intent outcomes | 40 unverified |
| Dietary, allergen and budget fixture violations | 0 |
| Average requested tool calls per intent | 3.35 |
| Average local fixture latency | 0.21 ms |
| API cost | Not measured; no external calls |

Latency varies by machine and run. The 100% figure only describes these scripted offline assertions; it is not a claim that Gemini completed the 40 user requests successfully.
