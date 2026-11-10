---
name: invoice-draft
description: Turn a one-line request ("invoice Mike Johnson $2,500 for the reputation build") into a numbered invoice in your own format, saved to Drive as PDF + Google Doc, with a payment-reminder email drafted for your review.
version: 1.0.0
trigger:
  - "create an invoice"
  - "invoice this client"
  - "bill the new lead"
  - "draft an invoice for"
  - "send them an invoice"
  - "make an invoice and remind them to pay"
  - "invoice for the build"
  - "new invoice"
integrations:
  - google-workspace          # Sheets (leads), Docs (template), Drive (PDF), Gmail (draft only)
  - vault-sqlite-fts5
  - telegram-send
inputs:
  - name: client
    description: Client or lead name as it appears in your Leads sheet
    required: true
  - name: amount
    description: Invoice total in your currency, exactly as you said it
    required: true
  - name: service
    description: What the invoice is for (matched against your vault for the line-item description)
    required: true
  - name: reminder
    description: Draft a payment-reminder email after the invoice (default yes)
    required: false
output_artifact: "wiki/finance/invoices/YYYY-MM-DD-INV-NNNN-[client-slug].md"
frequency: on-demand
pack: cfo
---

## When to run

A deal just closed on a call, or a lead said yes in a DM, and you want the invoice out before the moment cools. You say one sentence from your phone or your desk. Everything else (who the client is, what the service includes, how your invoices look, what number comes next) is already in your second brain and your Leads sheet.

## What you'll get

An invoice that looks like every other invoice you send, with the right client details, a line item written from your own service notes, and a number that is never reused. A PDF and an editable Google Doc land in Drive. A reminder email sits in Gmail drafts for you to read and send. You own the send button; the agent never emails a client on its own.

## Steps

1. **Load invoicing settings.** Read `schema/invoicing.md` from the vault. It holds: business name, address, payment terms, currency, invoice number prefix, Leads sheet ID and tab, invoice template Google Doc ID, Drive folder ID. If the file is missing, stop and show the user the settings template from the Output format section so they can create it. `schema/` is user-owned, so never write it yourself.
2. **Find the client.** Read the Leads sheet via the google-workspace skill (`sheets get`). Match `client` against the Name column, case-insensitive. If several rows match, list them and ask which one. If none match, ask before inventing anything.
3. **Check what's missing.** You need the client's email for the reminder. If the Email cell is blank, ask for it and offer to write it back to the sheet. Never guess an address.
4. **Respect the amount the user said.** Use `amount` exactly. If the sheet's Quoted value differs, mention it in your report ("sheet shows $3,400 quoted for a different service; invoiced $2,500 as asked") but do not substitute it.
5. **Write the line item from the vault.** Search the vault for `service` (`sqlite3 vault.db "SELECT path, title FROM pages_fts WHERE pages_fts MATCH '<service terms>' ORDER BY rank LIMIT 5;"`). Read the best match and write a one or two line description of what the client receives in the user's own words. Cite the page in the invoice note as a [[wikilink]].
6. **Allocate the number once.** Read `wiki/finance/invoice-ledger.md` (create it if absent with a table: Number | Date | Client | Amount | Status | Doc). The next number is the highest existing number plus one, formatted `<prefix>-YYYY-NNN`. Append the new row **before** generating any file, then use that one number in the file name, the document heading, the sub-heading, the Drive file name, and the email. Re-read the generated document and confirm every occurrence matches; fix any mismatch before reporting.
7. **Render.** Copy the template Doc into the Drive folder (`drive copy`), replace the placeholders `{{invoice_number}}`, `{{date}}`, `{{client_name}}`, `{{client_company}}`, `{{line_item}}`, `{{amount}}`, `{{terms}}`, then export a PDF into the same folder. Name both `YYYY-MM-DD-<number>-<client-slug>`.
8. **Draft the reminder.** If `reminder` isn't "no", create a Gmail **draft** (never send) to the client: subject `Invoice <number> — <service>`, a short polite body with amount, due terms and the PDF link. Follow the anti-AI-voice rules below.
9. **Record and report.** Write the invoice note to `wiki/finance/invoices/…` with status `draft`, update the ledger row with the Doc link, and reply with: number, amount, client, PDF link, Doc link, draft-email link. On voice or Telegram, keep the spoken reply to one sentence and send the links as text.

Anti-AI-voice rules for the email (enforced, not optional):

1. No "I hope this email finds you well", "just circling back", "please don't hesitate".
2. Three to five sentences. Say the amount and the due date in the first two.
3. No exclamation marks. No em-dashes.
4. Sign with the user's first name from `schema/invoicing.md`.

## Output format

Settings file the user creates once (`schema/invoicing.md`):

```markdown
---
type: schema
title: "Invoicing settings"
---
business_name: Your Studio LLC
business_address: 123 Main St, City, ST 00000
sender_first_name: Sam
currency: USD
payment_terms: Due on receipt
number_prefix: INV
leads_sheet_id: <Google Sheet ID>
leads_tab: Leads
template_doc_id: <Google Doc ID with {{placeholders}}>
drive_folder_id: <Drive folder ID>
```

Invoice note written to the wiki:

```markdown
---
type: wiki
title: "INV-2026-007 — Mike Johnson — AI reputation build"
created: YYYY-MM-DD
updated: YYYY-MM-DD
status: draft
sources: ["[[ai-reputation-manager]]", "leads-sheet"]
tags: [invoice, finance, cfo]
---

# INV-2026-007 — Mike Johnson

- Amount: $2,500 (due on receipt)
- Service: AI reputation build ([[ai-reputation-manager]])
- PDF: <drive link> · Doc: <docs link>
- Reminder draft: <gmail draft link> (not sent)
- Note: Leads sheet quoted $3,400 for a different service; invoiced $2,500 as asked.
```

## Example output (truncated)

```
INV-2026-007 for Mike Johnson, $2,500, is in Drive.
PDF: https://drive.google.com/…  Doc: https://docs.google.com/…
Reminder email is in your Gmail drafts, not sent.
Heads up: the Leads sheet had no email for Mike. I used the one you gave me and added it to the sheet.
```
