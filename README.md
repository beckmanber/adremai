# adremai

Describe your business once. Adremai turns that conversation into a website, a brand identity and a plan for finding your first customers.

[![Adremai — Enquanto você vive, seu cofundador trabalha.](public/brand/og.png)](https://adremai.com/)

**[Explore Adremai](https://adremai.com/)** · [Read the journal](https://adremai.com/journal/) · [Commercial licensing](#licensing)

Say you're building a scheduling tool for independent photographers. Halfway through, you decide to focus on wedding studios instead. Tell Adremai in the same conversation. It records the decision, works out which parts of the project depend on it and revisits those parts. You can see what changed and edit the site yourself.

That's the idea behind Adremai, an AI cofounder that remembers why you made each decision and keeps working between conversations.

## From a conversation to a company

- **Build the site.** Adremai writes the copy, designs the pages and tests the result in an isolated environment. The editor lets you rearrange sections, rewrite a headline or go back to an earlier version.
- **Keep the brand together.** The website, brand guide and business documents draw on the same company profile. Open the guide to copy a color or check how the brand should sound.
- **Choose what happens next.** Pick a proposed task or schedule a routine. The dashboard separates work in progress from finished results and keeps a record of approvals.

## How it works

| Start here | What happens |
| --- | --- |
| [Agents](src/lib/agents) and [pipeline](src/lib/pipeline) | Turn the founder's answers into decisions and coordinate the work that depends on them. |
| [Design](src/lib/design) and [site runtime](templates/t1) | Validate generated layouts and render them with a shared set of components. |
| [Build and publishing](src/lib/build) | Package a site, run checks and manage deployments. |
| [Background jobs](src/trigger) and [routines](src/lib/routines) | Run scheduled work outside the browser and record outcomes. |
| [Postgres migrations](supabase/migrations) | Define company data, permissions, approvals and billing records. |

The app uses Next.js and TypeScript, with Supabase for authentication and Postgres, Trigger.dev for background work and E2B for isolated builds. The interface is in Brazilian Portuguese.

## Run locally

Use Node.js 24 and npm.

```sh
git clone https://github.com/beckmanber/adremai.git
cd adremai
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Start with simulated providers. For authenticated workflows, configure a separate Supabase project in [.env.local](.env.example) and apply the [migrations](supabase/migrations) in order. Live publishing and paid services require their own credentials.

```sh
npm run typecheck
npm test
```

The test suite starts a temporary PostgreSQL instance. Campaign audio and private production files are excluded from this repository. Tests for those recordings are opt-in with `CAMPAIGN_MEDIA=1`.

## Launch status

The site builder, editor, brand documents and task system are implemented. Before opening the hosted service to new founders, we're validating Google sign-in, custom-domain publishing, email delivery and billing together, from the first conversation through a live customer site.

## Licensing

You can study, modify and share Adremai for noncommercial purposes under the [PolyForm Noncommercial License 1.0.0](LICENSE).

**Building a paid product or hosting Adremai for customers?** Commercial uses outside the [permitted purposes](https://polyformproject.org/licenses/noncommercial/1.0.0) require a separate paid license. [Email Bernardo Beckman](mailto:adremai.cofounder@gmail.com?subject=Adremai%20commercial%20license) with a short description of your product and how you plan to use Adremai to request a quote.
