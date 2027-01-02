---

name: eufaturo-cli
description: Issues and manages Portuguese invoicing documents on Eufaturo with the `eufaturo` CLI. Use when the user wants to create, issue, pay, correct, cancel or download an invoice, receipt, quote, credit note or transport guide, to register an advance a customer paid, or to manage customers, products and their variants, prices, recurring invoices, sequences, taxes, payment methods, shipping methods or stock on Eufaturo.
---

# Eufaturo CLI

Run `eufaturo --help` for every command and `eufaturo <command> --help` for one command's flags. Trust those over this page.

## Before anything else

Run `eufaturo auth:status`. It says which company commands use and whether it is `live` or `test`. **Documents issued in a `live` company are real and legally binding.** Tell the user which company you are about to change.

If nobody is signed in, ask the user to run `eufaturo auth`, which needs their browser. `auth:status` also shows the `host` commands go to; only change it with `eufaturo config:host` when the user asks. Each host has its own sign-ins, and `eufaturo auth:switch` can move to a company on another host. In CI, a key goes in `EUFATURO_API_KEY`. Never print a key.

## Ask the user first

These can't be undone and need `--force` when you run them:

- `document:finalize` issues a draft for good.
- `document:pay` issues a final receipt.
- `document:cancel` cancels an issued document.

Never pass `--force` to them unless the user asked for that action on that document. Creating a draft is safe: show it, then ask whether to issue it. Never pass a `--*-confirmed` flag to get past a refusal without telling the user what it says.

## Output

You get JSON without asking for it. Pick fields with `--fields=id,name,total.formatted`. Errors are one line of JSON on stderr with a `code`, and `errors` names each refused field. Exit code 4 means signed out, 5 means a value was refused. On `outcome_unknown`, the change may have gone through: look for it before running the command again.

Records are found by ID or by name: `eufaturo customer:get "Ana Silva"`. A name two records share is refused with their IDs.

## Amounts and dates

- Flags take amounts with their cents: `--amount=12.50`. JSON takes whole cents: `1250`.
- Flags take dates as `2026-12-31`. JSON takes `31/12/2026`.
- `unit_price` is without VAT, unless the line has `"price_includes_vat": true` or the command `--prices-include-vat=true`.

## Issue an invoice

```sh
eufaturo product:list --fields=id,name,code
eufaturo document:create --customer="Ana Silva" \
  --line='{"product_id":"<product id>","name":"Consulting","quantity":2,"unit_price":5000,"tax_id":"IVA_NOR"}'
eufaturo document:get <id> --fields=status,lines,total.formatted
eufaturo document:finalize <id> --force
eufaturo document:download <id> --output=invoice.pdf
```

A line without a `product_id` is a note with no amounts. Taxes go by code: `IVA_NOR` (normal), `IVA_INT` (intermediate), `IVA_RED` (reduced), `IVA_ISE` (exempt, which also needs an `exemption_code`).

The sequence, payment method and price group default to the company's own. Choose the type with `--type`, such as `quote`, `proforma` or `invoice_receipt`.

## Prices

```sh
eufaturo product:create --name="Mug" --code=MUG --tax-id=IVA_NOR --unit-id=un --price=12.50
eufaturo product:price "Mug" --price=13.00
eufaturo product:price "Mug" --price-group-id="Wholesale" --price=9.00
eufaturo product:price "Mug" --all-variants --price=13.00
eufaturo product:remove-price "Mug" --price-group-id="Wholesale" --force
```

A price goes in the default price group unless you name another. Repeat `--variant` to change several variants, or pass `--all-variants`. Removing the price in the default group also removes what the product costs, which the API keeps with it. `prices_include_vat` in `eufaturo product:get "Mug"` says whether the product's prices include VAT: check it before setting one. `eufaturo product:update "Mug" --prices-include-vat=true --force` changes that and leaves the numbers as they are, so set the prices again if they should change too.

## Drinks with a deposit (Volta)

`eufaturo product:deposit "Water 0.5 l" --containers=1` sets how many containers with a deposit each unit has: 6 for a pack of six, 0 for none. Documents then charge the deposit in a line of its own, so never add that line yourself.

## Sizes, colours and other variants

A new product has one variant. To sell it in more, add an option, which needs the value that first variant has, then create the others:

```sh
eufaturo product-option:create "T-shirt" --name=Size --value=M
eufaturo product-variant:create "T-shirt" --option=Size=L --sku=TS-L --price=15.00
eufaturo product-variant:update "T-shirt" TS-L --barcode=5601234567890 --force
eufaturo product-variant:list "T-shirt"
```

A variant needs a value for every option of its product, one `--option` each. An update keeps the ones not given. `eufaturo product-option:list` shows the options any product can share: use one with `--option-id` instead of `--name`. `eufaturo product-variant:delete` only archives a variant that was used, and its answer says which.

## Advances

Money a customer pays before the sale is invoiced is an advance. Drafting one makes an invoice receipt, and invoices can deduct it once it is finalized:

```sh
eufaturo customer-advance:create "Ana Silva" --amount=100.00 --tax-id=IVA_NOR
eufaturo customer-advance:list "Ana Silva" --fields=id,remaining.formatted
eufaturo document:create --customer="Ana Silva" --line='<line>' --advance=<advance id>
```

Amounts are before VAT. `--advance=<advance id>` deducts all that is left of it, and `--advance=<advance id>:50.00` only part.

## Stock

```sh
eufaturo stock:balance "Mug"
eufaturo stock:add "Mug" --location-id="Lisbon" --quantity=10
eufaturo stock:remove "Mug" --location-id="Lisbon" --quantity=2
eufaturo stock:transfer "Mug" --from-location-id="Lisbon" --to-location-id="Porto" --quantity=4
eufaturo stock:adjust "Mug" --location-id="Lisbon" --counted-quantity=6
```

`stock:adjust` replaces the stock in that place with the number counted, so give it the total and not the difference. A product with more than one variant needs `--variant`, by name or SKU: `eufaturo product:get "Mug" --fields=variants` lists them.

## Correct an issued document

An issued document is never edited. Draft a note, then finalize it:

```sh
eufaturo document:credit-note <id> --all --reason="Wrong price"
eufaturo document:credit-note <id> --line=<line id>:1 --reason="One unit returned"
```

Line IDs are in `eufaturo document:get <id> --fields=lines`.

A line with an `advance_id` deducts an advance. A credit note can give back part of it, in an amount before VAT: `--advance=<advance id>:30.00`. Without the amount, it gives back all of it.

## Commands that take JSON

`document:update`, and `create` and `update` of recurring invoices and shipping methods, take the request in `--data`: inline, `@file.json`, or `-` for stdin. An update sends only what changes.

A recurring invoice is made as a draft, and bills nobody until `recurring-invoice:start`. The IDs for `customer` come from `eufaturo customer:get <customer> --fields=id,price_group.id,currency.id,payment_method.id,language`:

```json recurring-invoice
{
    "name": "Website maintenance",
    "period": "monthly",
    "billing": "in_advance",
    "issuing": "draft",
    "starts_on": "<today or later, as 31/12/2026>",
    "sequence_id": "<sequence id>",
    "customer": {
        "id": "<customer id>",
        "price_group_id": "<price group id>",
        "currency_id": "EUR",
        "payment_method_id": "<payment method id>",
        "language": "pt"
    },
    "lines": [
        {
            "line_type": "product",
            "product_id": "<product id>",
            "name": "Maintenance",
            "quantity": 1,
            "unit_price": 5000,
            "tax_id": "IVA_NOR"
        }
    ]
}
```

When an invoice could not be made, `recurring-invoice:pause`, `recurring-invoice:end` and sometimes `recurring-invoice:resume` are refused until you say what happens to it, and the error names the periods waiting. Show the user those periods and ask, never choose for them. Then pass `--failed-invoice=issue` to still make it, or `--failed-invoice=skip` to leave it out. One choice covers every period.

A shipping method prices by weight in grams, or by order amount in cents:

```json shipping-method
{
    "name": { "pt": "Correio", "en": "Mail" },
    "is_active": true,
    "type": "shipping",
    "rate_basis": "weight",
    "zones": [
        {
            "name": "Portugal",
            "places": [{ "country": "PT" }],
            "rates": [
                { "up_to": 2000, "price": 450 },
                { "up_to": null, "price": 900 }
            ]
        }
    ]
}
```
