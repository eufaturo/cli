import {
  type FlatRecord,
  recordIn,
  recordsIn,
  textOf,
  words,
} from "../core/records.js";
import type { Resource } from "../core/resource.js";
import { timestamps } from "./settings.js";

/** `Invoice 2026/1`, or `Invoice` alone for a draft, which has no number yet. */
export const documentName = (document: FlatRecord): string =>
  document.document_number === null
    ? words(document.type)
    : `${words(document.type)} ${textOf(document.sequence_number)}`.trim();

/** `invoice FT 2026/3`, for the middle of a sentence. Its number keeps its capitals. */
export const documentInSentence = (document: FlatRecord): string => {
  const name = documentName(document);

  return name.charAt(0).toLowerCase() + name.slice(1);
};

const lineText = (line: FlatRecord): string => {
  const quantity = textOf(line.quantity);

  return quantity === ""
    ? textOf(line.name)
    : `${quantity} × ${textOf(line.name)}, ${textOf(line.total)}`;
};

export const documents: Resource = {
  topic: "document",
  path: "/v1/documents",
  noun: "document",
  plural: "documents",
  name: documentName,
  alsoKnownAs: (document) => [textOf(document.sequence_number)],
  columns: {
    headers: ["ID", "Document", "Status", "Date", "Customer", "Total"],
    row: (document) => [
      document.id,
      documentName(document),
      words(document.status),
      textOf(document.date),
      textOf(document.counterparty),
      textOf(document.total),
    ],
  },
  details: (document) => [
    { label: "Document", value: documentName(document), suffix: document.id },
    { label: "Status", value: words(document.status) },
    {
      label: "Customer",
      value: textOf(document.counterparty),
      suffix: textOf(recordIn(document, "counterparty")?.vat_number),
    },
    { label: "Date", value: textOf(document.date) },
    { label: "Due", value: textOf(document.due_date) },
    { label: "Reference", value: textOf(document.reference) },
    {
      label: "Lines",
      value: recordsIn(document, "lines").map(lineText).join("\n"),
    },
    { label: "Without VAT", value: textOf(document.total_without_tax) },
    { label: "VAT", value: textOf(document.tax_total) },
    { label: "Total", value: textOf(document.total) },
    { label: "Paid", value: textOf(document.total_paid) },
    { label: "Still due", value: textOf(document.total_due) },
    ...timestamps(document),
  ],
  include: ["counterparty", "lines", "taxes", "sequence"],
};

export const recurringInvoices: Resource = {
  topic: "recurring-invoice",
  path: "/v1/recurring-invoices",
  noun: "recurring invoice",
  plural: "recurring invoices",
  name: (invoice) => textOf(invoice.name),
  columns: {
    headers: ["ID", "Name", "Status", "Period", "Next issue"],
    row: (invoice) => [
      invoice.id,
      textOf(invoice.name),
      words(invoice.status),
      words(invoice.period),
      textOf(invoice.next_issue_on),
    ],
  },
  details: (invoice) => [
    { label: "Name", value: textOf(invoice.name), suffix: invoice.id },
    { label: "Status", value: words(invoice.status) },
    { label: "Period", value: words(invoice.period) },
    { label: "Billing", value: words(invoice.billing) },
    { label: "Issuing", value: words(invoice.issuing) },
    { label: "Starts", value: textOf(invoice.starts_on) },
    { label: "Ends", value: textOf(invoice.ends_on) },
    { label: "Issued", value: textOf(invoice.issued_count) },
    { label: "Next issue", value: textOf(invoice.next_issue_on) },
    ...timestamps(invoice),
  ],
  data: true,
};

/** What pausing, resuming and ending ask when an invoice is still waiting to be made. */
export const failedInvoice = {
  key: "failed_invoice",
  flag: "failed-invoice",
  label: "Invoice that could not be made",
  description:
    "Whether to still make an invoice that could not be made, or leave it out",
  options: {
    issue: (invoice: FlatRecord) =>
      invoice.issuing === "draft" ? "Still prepare it" : "Still issue it",
    skip: (invoice: FlatRecord) =>
      invoice.issuing === "draft" ? "Don't prepare it" : "Don't issue it",
  },
};
